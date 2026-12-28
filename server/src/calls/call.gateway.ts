import { Inject, Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { type RawData, WebSocket } from "ws";
import { z } from "zod";

import { Buckets } from "../gate/buckets.ts";
import { FrontDoor, GOODBYE_MS, keepAsking, parse, REFUSED, signOut, toBuffer } from "../lines/front-door.ts";
import { type Caller, CallService } from "./call.service.ts";
import { voiceOf, voiceSchema } from "./voices.ts";

const PATH = "/calls";
/** The app takes a line without a message for longer than three of these for dead. */
const BEAT_MS = 2_000;
/** Taps, and a slider that is moved. Everything else is a mistake or worse. */
const CONTROLS = { atOnce: 20, aSecond: 5 };
const MOST_IGNORED = 1_000;
const LONGEST_REPORT = 1_000;

const startSchema = voiceSchema.extend({
  type: z.literal("start"),
  token: z.string().min(1),
  callId: z.uuid(),
  hasCaptions: z.boolean().default(false),
  /** How much of Dolphin's sound has got there on this call, on all its lines. An app from before does not say so. */
  receivedBytes: z.number().int().min(0).nullable().catch(null).default(null),
});
const messageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mute"), isMuted: z.boolean() }),
  voiceSchema.extend({ type: z.literal("voice") }),
  z.object({ type: z.literal("cutIn") }),
  z.object({ type: z.literal("end") }),
  /** How well the microphone worked, in numbers. It comes once, at the end. */
  z.looseObject({ type: z.literal("report") }),
]);

/** The phone line between the app and Dolphin. What Dolphin says is sound too, in 24 kHz. */
@Injectable()
export class CallGateway implements OnApplicationBootstrap {
  private readonly logger = new Logger(CallGateway.name);

  constructor(
    @Inject(FrontDoor) private readonly door: FrontDoor,
    @Inject(CallService) private readonly calls: CallService,
  ) {}

  onApplicationBootstrap(): void {
    this.door.open(PATH, (...line) => this.putThrough(...line));
  }

  private async putThrough(socket: WebSocket, data: RawData, isBinary: boolean, onKnown: () => void): Promise<void> {
    const start = startSchema.safeParse(isBinary ? null : parse(data));
    if (!start.success) return signOut(socket, "No sign-in");

    const caller = callerAt(socket, start.data.hasCaptions);
    const controls = new Buckets(CONTROLS.atOnce, CONTROLS.aSecond);
    let userId: string | null = null;
    let hasHungUp = false;
    let heardBytes = 0;
    let ignored = 0;
    // Sound can come while the call is being opened, and all but the end of it is said after that.
    socket.on("message", (more, isSound) => {
      if (isSound) {
        const sound = toBuffer(more);
        heardBytes += sound.length;
        if (userId) this.calls.hear(userId, caller, sound);
        return;
      }
      const message = messageSchema.safeParse(parse(more)).data;
      if (message?.type === "end") hasHungUp = true;
      else if (controls.take("") > 0) {
        ignored += 1;
        if (ignored > MOST_IGNORED) socket.terminate();
        return;
      }
      if (!userId || !message) return;
      if (message.type === "mute") this.calls.setMuted(userId, caller, message.isMuted);
      if (message.type === "voice") this.calls.setVoice(userId, caller, voiceOf(message));
      if (message.type === "cutIn") this.calls.cutIn(userId, caller);
      if (message.type === "end") this.calls.hangUp(userId, caller);
      // It can come when the call is over already, and Dolphin has hung up.
      if (message.type === "report") this.logger.log(`The microphone of call ${start.data.callId}: ${JSON.stringify(message).slice(0, LONGEST_REPORT)}`);
    });
    const user = await this.door.userOf(start.data.token);
    if (!user) return signOut(socket, "Not signed in");
    userId = user.id;
    onKnown();

    const refusal = await this.calls.connect(user.id, start.data.callId, voiceOf(start.data), caller, start.data.receivedBytes);
    if (refusal) return socket.close(REFUSED, refusal);
    // They gave up before Dolphin was there.
    if (hasHungUp) return this.calls.hangUp(user.id, caller);
    if (socket.readyState !== WebSocket.OPEN) return this.calls.lose(user.id, caller);

    keepAsking(socket);
    // The app cannot ask, so it is told that somebody is there, and how much of what it sends arrives.
    const beat = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "beat", heardBytes }));
    }, BEAT_MS);
    socket.once("close", () => {
      clearInterval(beat);
      this.calls.lose(user.id, caller);
    });
  }
}

/** Captions are what both sides say. The app does not show them, but a test can ask for them. */
function callerAt(socket: WebSocket, hasCaptions: boolean): Caller {
  const send = (message: object) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  return {
    show: (state) => send({ type: "state", state }),
    play: (sound) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(sound);
    },
    hold: () => send({ type: "hold" }),
    goOn: () => send({ type: "goOn" }),
    drop: () => send({ type: "drop" }),
    caption: (who, text) => {
      if (hasCaptions) send({ type: "caption", who, text });
    },
    onChatChange: () => send({ type: "chat" }),
    onEnd: (reason, seconds, isSaved) => {
      send({ type: "ended", reason, seconds: Math.round(seconds), isSaved });
      // The app closes the line itself, after it has said how well the microphone worked.
      if (isSaved) setTimeout(() => socket.close(1000), GOODBYE_MS).unref();
    },
    onSaved: () => socket.close(1000),
    onReplaced: () => socket.close(1000),
  };
}
