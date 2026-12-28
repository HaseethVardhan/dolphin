import { WebSocket } from "ws";
import { z } from "zod";

import { sarvamKey } from "../agent-core/index.ts";
import type { Voice } from "./voices.ts";

const KEEP_ALIVE_MS = 20_000;
/** A line can be gone without a word, and then takes everything that is sent without an error. */
export const PING_MS = 10_000;
const OPEN_MS = 8_000;
const HEARD_RATE = 16_000;
export const SPOKEN_RATE = 24_000;
/** A tenth of a second. Sarvam takes at most 16,000 bytes at once. */
export const PIECE_BYTES = 3_200;
/** Quiet for this long is the end of what somebody says, whatever is set below. */
const END_OF_WORDS_BYTES = 6 * PIECE_BYTES;
/** Sarvam says so for a text that it does not take. The line stays, and the next sentence is fine. */
const REFUSED_TEXT = 422;

const addressSchema = z.url({ protocol: /^wss?$/ }).default("wss://api.sarvam.ai");

function settings(): { url: string; key: string } | null {
  const url = addressSchema.safeParse(process.env.SARVAM_SPEECH_URL);
  const key = sarvamKey();
  return url.success && key ? { url: url.data.replace(/\/$/, ""), key } : null;
}

export function canSpeak(): boolean {
  return settings() !== null;
}

/** A line to Sarvam. `onEnd` is called once, whatever ends it but `close`. */
export function connect(
  path: string,
  { onMessage, onEnd }: { onMessage: (message: unknown) => void; onEnd: (why: string) => void },
) {
  const to = settings();
  if (!to) throw new Error("Set SARVAM_API_KEY in server/.env.");
  const socket = new WebSocket(`${to.url}${path}`, {
    headers: { "api-subscription-key": to.key },
    handshakeTimeout: OPEN_MS,
    perMessageDeflate: false,
  });
  /** What was sent before the connection was there. */
  let waiting: (string | Buffer)[] = [];
  let isOver = false;
  const end = (why: string) => {
    if (isOver) return;
    isOver = true;
    socket.terminate();
    onEnd(why);
  };
  socket.on("open", () => {
    for (const data of waiting) socket.send(data);
    waiting = [];
  });
  socket.on("message", (data) => {
    if (isOver) return;
    try {
      onMessage(JSON.parse(String(data)));
    } catch (error) {
      end(`unexpected message: ${String(error)}`);
    }
  });
  socket.on("error", (error) => end(error.message));
  socket.on("close", (code, reason) => end(`closed with ${code} ${String(reason)}`));

  return {
    send: (data: string | Buffer) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(data);
      else if (socket.readyState === WebSocket.CONNECTING) waiting.push(data);
    },
    /** As if it had ended by itself. */
    end,
    close: () => {
      isOver = true;
      waiting = [];
      socket.terminate();
    },
  };
}

export type Heard =
  | { type: "started" }
  | { type: "words"; text: string }
  | { type: "stopped" }
  /** All that was said since it started. Can be empty. */
  | { type: "said"; text: string };

const heardSchema = z.object({ event: z.string(), text: z.string().default(""), message: z.string().default(""), is_fatal: z.boolean().default(false) });

export interface Ears {
  /** 16 kHz, mono, 16 bit. */
  hear: (sound: Buffer) => void;
  /** No more sound comes for now, so what was said is over. */
  endWords: () => void;
  close: () => void;
}

/**
 * What counts as speech. Tried with short answers, traffic, knocks and people nearby: with at least 250 ms, which is what
 * Sarvam takes by itself, a quick "haan" or "no" is not heard at all, and with 80 no knock was taken for a word.
 */
function hearingSettings() {
  const settingOf = (name: string, usual: number, most: number) =>
    String(z.coerce.number().min(0).max(most).catch(usual).parse(process.env[name]?.trim() || undefined));
  return {
    threshold: settingOf("SPEECH_THRESHOLD", 0.5, 1),
    min_speech_duration_ms: settingOf("SPEECH_LEAST_MS", 80, 1_000),
    silence_duration_ms: settingOf("SPEECH_SILENCE_MS", 400, 2_000),
    prefix_padding_ms: "300",
  };
}

/** See https://docs.sarvam.ai/api-reference/speech-to-text/transcribe/realtime/ws. */
export function openEars(
  onHeard: (heard: Heard) => void,
  onLost: (why: string) => void,
  /** Something went wrong, but the line is still there. */
  onProblem: (problem: string) => void = () => {},
): Ears {
  const query = new URLSearchParams({
    model: "saaras:v4",
    language_code: "auto",
    mode: "codemix",
    stream_type: "fast",
    endpointing: "vad",
    encoding: "linear16",
    sample_rate: String(HEARD_RATE),
    ...hearingSettings(),
  });
  let answeredAt = Date.now();
  const connection = connect(`/speech-to-text-realtime/ws?${query}`, {
    onMessage: (message) => {
      answeredAt = Date.now();
      const { event, text, message: problem, is_fatal } = heardSchema.parse(message);
      if (event === "vad.speech_start") onHeard({ type: "started" });
      else if (event === "transcript.partial") onHeard({ type: "words", text });
      else if (event === "vad.speech_end") onHeard({ type: "stopped" });
      else if (event === "transcript.final") onHeard({ type: "said", text: text.trim() });
      else if (event === "error" && is_fatal) throw new Error(problem);
      else if (event === "error") onProblem(problem);
    },
    onEnd: (why) => {
      clearInterval(keepAlive);
      onLost(why);
    },
  });
  let heardAt = Date.now();
  const hear = (sound: Buffer) => {
    heardAt = Date.now();
    for (let at = 0; at < sound.length; at += PIECE_BYTES) connection.send(sound.subarray(at, at + PIECE_BYTES));
  };
  const keepAlive = setInterval(() => {
    if (Date.now() - answeredAt > 3 * PING_MS) return connection.end("it does not answer");
    connection.send(JSON.stringify({ event: "ping" }));
    // It hangs up after a minute without sound, and a muted user sends none.
    if (Date.now() - heardAt >= KEEP_ALIVE_MS) hear(Buffer.alloc(PIECE_BYTES));
  }, PING_MS);
  return {
    hear,
    endWords: () => hear(Buffer.alloc(END_OF_WORDS_BYTES)),
    close: () => {
      clearInterval(keepAlive);
      connection.close();
    },
  };
}

const spokenSchema = z.object({
  type: z.string(),
  data: z
    .object({ audio: z.string().default(""), event_type: z.string().default(""), message: z.string().default(""), code: z.unknown().optional() })
    .default({ audio: "", event_type: "", message: "" }),
});

export interface Mouth {
  /** Says a sentence after those before it. */
  say: (text: string, language: string) => void;
  close: () => void;
}

/** See https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/streaming-api/web-socket. */
export function openMouth(
  voice: Voice,
  /** 24 kHz, mono, 16 bit. */
  onSound: (sound: Buffer) => void,
  /** Once for each sentence, after its last sound. */
  onSaid: () => void,
  onLost: (why: string) => void,
  /** It leaves out a sentence, and goes on with the next one. */
  onProblem: (problem: string) => void = () => {},
): Mouth {
  let language = "";
  const connection = connect("/text-to-speech/ws?model=bulbul:v4-flash&send_completion_event=true", {
    onMessage: (message) => {
      const { type, data } = spokenSchema.parse(message);
      if (type === "audio") onSound(Buffer.from(data.audio, "base64"));
      // This also comes for a sentence that it did not take.
      else if (type === "event" && data.event_type === "final") onSaid();
      else if (type === "error" && data.code === REFUSED_TEXT) onProblem(data.message);
      else if (type === "error") throw new Error(data.message);
    },
    onEnd: (why) => {
      clearInterval(keepAlive);
      onLost(why);
    },
  });
  const send = (type: string, data?: object) => connection.send(JSON.stringify({ type, ...(data && { data }) }));
  const keepAlive = setInterval(() => send("ping"), KEEP_ALIVE_MS);
  return {
    say: (text, spoken) => {
      if (spoken !== language) {
        language = spoken;
        send("config", {
          language_code: language,
          speaker: voice.speaker,
          pace: voice.pace,
          output_audio_codec: "linear16",
          speech_sample_rate: SPOKEN_RATE,
          min_buffer_size: 30,
        });
      }
      send("text", { text });
      send("flush");
    },
    close: () => {
      clearInterval(keepAlive);
      connection.close();
    },
  };
}
