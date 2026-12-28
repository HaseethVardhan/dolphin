import { z } from "zod";

import { connect, PIECE_BYTES, PING_MS } from "../calls/sarvam.ts";

/** Of 16 kHz, mono, 16 bit. */
export const BYTES_A_SECOND = 32_000;
/**
 * How many times faster than speech Sarvam gets what comes all at once, after a line was gone. When it gets that in one go
 * and then hears that it is over, it sometimes ends before it has listened to all of it. Tried up to 16 times.
 */
const FASTEST = 5;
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
  /** What was said, by the number of the turn, until it went to the app. */
  const turns = new Map<number, { text: string; isFinished: boolean; end: number }>();
  /** The last turn that did. */
  let given = -1;
  let untilByte = 0;
  let isFinishing = false;
  let isReady = false;
  /** What Sarvam still has to get. Somebody who speaks never waits here. */
  let waiting: Buffer[] = [];
  /** When it may get the next piece. */
  let nextAt = 0;
  let next: NodeJS.Timeout | undefined;
  let answeredAt = Date.now();
  let late: NodeJS.Timeout | undefined;

  const inOrder = () => [...turns].sort(([one], [other]) => one - other);
  const showWords = () => onWords(inOrder().map(([, { text }]) => text).filter(Boolean).join(" "));
  /**
   * Gives the app the turns that are finished, up to the first that is not. Sarvam finishes them in order. If it ever does
   * not, a later one may not go first: the app forgets the sound of everything before it. At the end all of them go.
   */
  const give = (isEnd = false) => {
    for (const [turn, { text, isFinished, end }] of inOrder()) {
      if (!isFinished && !isEnd) return;
      turns.delete(turn);
      given = turn;
      // Whole samples only.
      untilByte = Math.max(untilByte, Math.floor((end * BYTES_A_SECOND) / 2) * 2);
      onText(text, untilByte);
    }
  };
  const stop = () => {
    clearInterval(keepAlive);
    clearTimeout(late);
    clearTimeout(next);
    waiting = [];
  };
  const connection = connect(`/v2/dictate/ws?${query}`, {
    onMessage: (message) => {
      answeredAt = Date.now();
      const { event, utterance_idx: turn, text, end_s: end, degraded, code, message: problem, is_fatal: isFatal } = messageSchema.parse(message);
      if (event === "session.begin") {
        isReady = true;
        pass();
        return onReady();
      }
      if (event === "error" && (isFatal || code === LOST_SOUND)) throw new Error(`${code}: ${problem}`);
      if (event === "session.end") {
        // It also says so when it has to restart.
        if (!isFinishing) throw new Error("it ended by itself");
        stop();
        connection.close();
        give(true);
        return onDone();
      }
      const isFinished = event === "dictation.final";
      if (!isFinished && event !== "transcript.partial" && event !== "transcript.final") return;
      const known = turns.get(turn);
      if (turn <= given || known?.isFinished) return;
      if (isFinished && degraded && NOT_HEARD.test(degraded)) throw new Error(degraded);
      turns.set(turn, { text: text.trim(), isFinished, end: end ?? known?.end ?? 0 });
      if (isFinished) give();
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

  /** Passes on what waits, no faster than Sarvam can listen, and then that it is over. */
  const pass = () => {
    clearTimeout(next);
    if (!isReady) return;
    while (waiting.length > 0) {
      const now = Date.now();
      if (nextAt > now) {
        next = setTimeout(pass, nextAt - now);
        return;
      }
      const piece = waiting.shift()!;
      send("audio_input", { audio: piece.toString("base64") });
      nextAt = Math.max(nextAt, now) + (piece.length / BYTES_A_SECOND / FASTEST) * 1_000;
    }
    if (!isFinishing || late) return;
    send("end");
    late = setTimeout(() => connection.end("it does not finish"), FINISH_MS);
  };

  return {
    hear: (sound) => {
      if (isFinishing) return;
      for (let at = 0; at < sound.length; at += PIECE_BYTES) waiting.push(sound.subarray(at, at + PIECE_BYTES));
      pass();
    },
    finish: () => {
      isFinishing = true;
      pass();
    },
    close: () => {
      stop();
      connection.close();
    },
  };
}
