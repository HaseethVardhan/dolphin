import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { type RawData, WebSocket } from "ws";
import { z } from "zod";

import { canSpeak } from "../calls/sarvam.ts";
import { Buckets } from "../gate/buckets.ts";
import { FrontDoor, keepAsking, parse, REFUSED, signOut, toBuffer } from "../lines/front-door.ts";
import { BYTES_A_SECOND, openWriter, type Writer } from "./dictate.ts";

const PATH = "/dictation";
/** The app takes a line without a message for longer than three of these for dead. */
const BEAT_MS = 2_000;
/** A person taps now and then. A line that breaks is opened again, a few times in a row. */
const STARTS = { atOnce: 20, aSecond: 1 / 5 };
const TIDY_EVERY_MS = 60_000;
/** More than anybody types into one message. Whoever says more taps again. */
const MOST_SECONDS = 10 * 60;
/** Nobody speaks any more, and the microphone was forgotten. */
const QUIET_MS = 60_000;
/** Sound comes as fast as it is spoken, but for what the app has kept while it had no line, which comes at once. */
const KEPT_BYTES = 70 * BYTES_A_SECOND;
const FASTEST = 1.25;

const startSchema = z.object({ type: z.literal("start"), token: z.string().min(1) });
const endSchema = z.object({ type: z.literal("end") });

/** Why it is over: the user was done, said nothing for long, or said all that fits. */
type Why = "asked" | "quiet" | "long";

/**
 * Where the app comes in to have a message written down that the user speaks. It sends sound, and gets the words back while
 * they are spoken. Nothing of it is kept or logged here: the text is a draft on the device of the user, until they send it.
 */
@Injectable()
export class DictationGateway implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(DictationGateway.name);
  private readonly starts = new Buckets(STARTS.atOnce, STARTS.aSecond);
  /** Who speaks right now. Nobody does so twice, so a second line takes the place of a dead one. */
  private readonly speaking = new Map<string, WebSocket>();
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(FrontDoor) private readonly door: FrontDoor) {}

  onApplicationBootstrap(): void {
    this.door.open(PATH, (...line) => this.putThrough(...line));
    this.timer = setInterval(() => this.starts.tidy(), TIDY_EVERY_MS);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  private async putThrough(socket: WebSocket, data: RawData, isBinary: boolean, onKnown: () => void): Promise<void> {
    const start = startSchema.safeParse(isBinary ? null : parse(data));
    if (!start.success) return signOut(socket, "No sign-in");

    const startedAt = Date.now();
    let writer: Writer | null = null;
    /** What was said before we know who it is. */
    let early: Buffer[] = [];
    let heardBytes = 0;
    /** Set once nothing more is taken. */
    let over: Why | null = null;
    const finish = (why: Why) => {
      if (over) return;
      over = why;
      writer?.finish();
    };
    // The first words come right behind the sign-in.
    socket.on("message", (more, isSound) => {
      if (!isSound) {
        if (endSchema.safeParse(parse(more)).success) finish("asked");
        return;
      }
      if (over) return;
      const sound = toBuffer(more);
      heardBytes += sound.length;
      const most = KEPT_BYTES + ((Date.now() - startedAt) / 1_000) * BYTES_A_SECOND * FASTEST;
      if (heardBytes > most) return socket.terminate();
      if (writer) writer.hear(sound);
      else early.push(sound);
      if (heardBytes >= MOST_SECONDS * BYTES_A_SECOND) finish("long");
    });

    const user = await this.door.userOf(start.data.token);
    if (!user) return signOut(socket, "Not signed in");
    onKnown();
    if (socket.readyState !== WebSocket.OPEN) return;
    if (this.starts.take(user.id) > 0) return socket.close(REFUSED, "busy");
    if (!canSpeak()) return socket.close(REFUSED, "unavailable");
    this.speaking.get(user.id)?.close(REFUSED, "elsewhere");
    this.speaking.set(user.id, socket);

    const send = (message: object) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };
    let words = 0;
    let quiet: NodeJS.Timeout | undefined;
    const waitForWords = () => {
      clearTimeout(quiet);
      quiet = setTimeout(() => finish("quiet"), QUIET_MS);
    };
    const line = openWriter({
      onReady: () => send({ type: "ready" }),
      onWords: (text) => {
        waitForWords();
        send({ type: "words", text });
      },
      onText: (text, untilByte) => {
        waitForWords();
        words += text.split(/\s+/).filter(Boolean).length;
        send({ type: "text", text, untilByte });
      },
      onDone: () => {
        this.logger.log(`Dictation: ${Math.round(heardBytes / BYTES_A_SECOND)} s of sound, ${words} words, over because ${over}`);
        send({ type: "done", why: over });
        socket.close(1000);
      },
      onLost: (why) => {
        this.logger.warn(`Dictation broke: ${why}`);
        // The app comes again, with everything that is not written yet.
        socket.close(1011);
      },
    });
    writer = line;
    waitForWords();
    keepAsking(socket);
    // The app cannot ask, so it is told that somebody is there, and how much of what it sends arrives.
    const beat = setInterval(() => send({ type: "beat", heardBytes }), BEAT_MS);
    socket.once("close", () => {
      clearInterval(beat);
      clearTimeout(quiet);
      line.close();
      if (this.speaking.get(user.id) === socket) this.speaking.delete(user.id);
    });
    for (const sound of early) line.hear(sound);
    early = [];
    // They were done before we knew who they are.
    if (over) line.finish();
  }
}
