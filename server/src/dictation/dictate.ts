import { z } from "zod";

import { connect, PIECE_BYTES, PING_MS } from "../calls/sarvam.ts";

/** Of 16 kHz, mono, 16 bit. */
export const BYTES_A_SECOND = 32_000;
/** It takes a third of a second. After this it will not come any more. */
const FINISH_MS = 12_000;
/** Sarvam lost some of the sound, or did not understand a turn. Both can work with the same sound the next time. */
const LOST_SOUND = "audio_lost";
const NOT_HEARD = /^asr_/;

const messageSchema = z.object({
  event: z.string(),
  utterance_idx: z.number().int().default(0),
  text: z.string().default(""),
  /** Where in the sound a turn ends, in seconds. */
  end_s: z.coerce.number().min(0).nullish(),
  /** Why the text is not finished, or not there. */
  degraded: z.string().nullish(),
  code: z.string().default(""),
  message: z.string().default(""),
  is_fatal: z.boolean().default(false),
});

export interface WriterEvents {
  onReady: () => void;
  /** What was said and is not finished yet, as far as it is understood now. It takes the place of what came before. */
  onWords: (words: string) => void;
  /** The next piece of finished text, and how much of the sound is in all of them by now. It can be empty. */
  onText: (text: string, untilByte: number) => void;
  /** Everything has been said, after `finish`. */
  onDone: () => void;
  onLost: (why: string) => void;
}

export interface Writer {
  /** 16 kHz, mono, 16 bit. It may come faster than it was spoken. */
  hear: (sound: Buffer) => void;
  /** Nothing more comes, so the last words can be written. */
  finish: () => void;
  close: () => void;
}

/**
 * Writes down what somebody says as they would have typed it: without "um", with what they corrected already corrected,
 * and each language in its own letters. Each pause ends a turn, and each turn is finished by itself.
 *
 * See https://docs.sarvam.ai/api-reference/dictate/ws.
 */
export function openWriter({ onReady, onWords, onText, onDone, onLost }: WriterEvents): Writer {
  const query = new URLSearchParams({
    language_code: "auto",
    // As people type in India: English words in English letters.
    mode: "codemix",
    // Only the words that are not finished come sooner with it.
    stream_type: "fast",
    encoding: "linear16",
    sample_rate: "16000",
    return_timestamps: "true",
  });
  /** By their number, in the order that they were said. */
  const unfinished = new Map<number, string>();
  const ends = new Map<number, number>();
  let finished = -1;
  let untilByte = 0;
  let isFinishing = false;
  let answeredAt = Date.now();
  let late: NodeJS.Timeout | undefined;

  const showWords = () => onWords([...unfinished.values()].filter(Boolean).join(" "));
  const stop = () => {
    clearInterval(keepAlive);
    clearTimeout(late);
  };
  const connection = connect(`/v2/dictate/ws?${query}`, {
    onMessage: (message) => {
      answeredAt = Date.now();
      const { event, utterance_idx: turn, text, end_s: end, degraded, code, message: problem, is_fatal: isFatal } = messageSchema.parse(message);
      if (event === "session.begin") return onReady();
      if (event === "error" && (isFatal || code === LOST_SOUND)) throw new Error(`${code}: ${problem}`);
      if (event === "session.end") {
        // It also says so when it has to restart.
        if (!isFinishing) throw new Error("it ended by itself");
        stop();
        connection.close();
        return onDone();
      }
      if (turn <= finished) return;
      if (event === "transcript.partial" || event === "transcript.final") {
        unfinished.set(turn, text.trim());
        if (event === "transcript.final" && end) ends.set(turn, end);
        showWords();
      }
      if (event !== "dictation.final") return;
      if (degraded && NOT_HEARD.test(degraded)) throw new Error(degraded);
      finished = turn;
      // Whole samples only.
      untilByte = Math.max(untilByte, Math.floor(((ends.get(turn) ?? 0) * BYTES_A_SECOND) / 2) * 2);
      ends.delete(turn);
      unfinished.delete(turn);
      onText(text.trim(), untilByte);
      showWords();
    },
    onEnd: (why) => {
      stop();
      onLost(why);
    },
  });
  const send = (event: string, more?: object) => connection.send(JSON.stringify({ event, ...more }));
  const keepAlive = setInterval(() => {
    if (Date.now() - answeredAt > 3 * PING_MS) return connection.end("it does not answer");
    send("ping");
  }, PING_MS);

  return {
    hear: (sound) => {
      if (isFinishing) return;
      for (let at = 0; at < sound.length; at += PIECE_BYTES) {
        send("audio_input", { audio: sound.subarray(at, at + PIECE_BYTES).toString("base64") });
      }
    },
    finish: () => {
      if (isFinishing) return;
      isFinishing = true;
      send("end");
      late = setTimeout(() => connection.end("it does not finish"), FINISH_MS);
    },
    close: () => {
      stop();
      connection.close();
    },
  };
}
