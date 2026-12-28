import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";

import {
  type BeforeApplicationShutdown,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  UnauthorizedException,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { type RawData, WebSocket, WebSocketServer } from "ws";
import { z } from "zod";

import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";
import { Buckets } from "../gate/buckets.ts";
import { addressOf, networkOf } from "../gate/network.ts";
import { watch } from "../pulse/pulse.ts";
import { type Caller, CallService } from "./call.service.ts";
import { voiceOf, voiceSchema } from "./voices.ts";

const PATH = "/calls";
/** One second of sound from a microphone. The app sends much less at once. */
const MOST_BYTES = 32_000;
const SIGN_IN_MS = 8_000;
/** Then a line that does not say goodbye back is cut. */
const GOODBYE_MS = 1_000;
/** Lines of people who have not said yet who they are. */
const MOST_STRANGERS = 2_000;
/** Of them, from one network. A mobile network can have thousands of users, and each is a stranger for less than a second. */
const MOST_FROM_ONE_NETWORK = 50;
const PING_MS = 15_000;
/** The app takes a line without a message for longer than three of these for dead. */
const BEAT_MS = 2_000;
/** Taps, and a slider that is moved. Everything else is a mistake or worse. */
const CONTROLS = { atOnce: 20, aSecond: 5 };
const MOST_IGNORED = 1_000;
const LONGEST_REPORT = 1_000;
/** The app has to wait for longer than this before it calls again. */
const REFUSED = 4000;
const SIGNED_OUT = 4001;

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

/**
 * The phone line between the app and Dolphin. Text messages are JSON, and binary ones are sound: 16 kHz from
 * the app, 24 kHz to it, mono, 16 bit. The token comes in the first message, because addresses end up in logs.
 */
@Injectable()
export class CallGateway implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(CallGateway.name);
  private readonly lines = new WebSocketServer({ noServer: true, maxPayload: MOST_BYTES, perMessageDeflate: false });
  private server: Server | null = null;
  /** How many there are of each network. */
  private readonly strangers = new Map<string, number>();

  constructor(
    @Inject(HttpAdapterHost) private readonly host: HttpAdapterHost,
    @Inject(CallService) private readonly calls: CallService,
    @Inject(SupabaseAuthGuard) private readonly guard: SupabaseAuthGuard,
  ) {}

  onApplicationBootstrap(): void {
    this.server = this.host.httpAdapter.getHttpServer() as Server;
    this.server.on("upgrade", this.onUpgrade);
    watch("lines", () => this.lines.clients.size);
  }

  beforeApplicationShutdown(): void {
    this.server?.off("upgrade", this.onUpgrade);
    // The app calls again at once, and finds another server.
    for (const socket of this.lines.clients) socket.close(1012);
  }

  private readonly onUpgrade = (request: IncomingMessage, connection: Duplex, head: Buffer): void => {
    const network = networkOf(addressOf(request));
    const refusal = request.url?.split("?")[0] !== PATH ? "404 Not Found" : this.areTooMany(network) ? "503 Service Unavailable" : null;
    if (refusal) {
      // Nobody else listens any more, and an error that nobody hears ends the server.
      connection.on("error", () => connection.destroy());
      connection.end(`HTTP/1.1 ${refusal}\r\nConnection: close\r\n\r\n`);
      return;
    }
    this.lines.handleUpgrade(request, connection, head, (socket) => this.answer(socket, network));
  };

  private areTooMany(network: string): boolean {
    const all = [...this.strangers.values()].reduce((sum, count) => sum + count, 0);
    return all >= MOST_STRANGERS || (this.strangers.get(network) ?? 0) >= MOST_FROM_ONE_NETWORK;
  }

  private answer(socket: WebSocket, network: string): void {
    socket.on("error", (error) => this.logger.warn(`A line broke: ${error.message}`));
    this.strangers.set(network, (this.strangers.get(network) ?? 0) + 1);
    let isStranger = true;
    const noLongerStrange = () => {
      if (!isStranger) return;
      isStranger = false;
      const left = (this.strangers.get(network) ?? 1) - 1;
      if (left > 0) this.strangers.set(network, left);
      else this.strangers.delete(network);
    };
    const timeout = setTimeout(() => signOut(socket, "No sign-in"), SIGN_IN_MS);
    socket.once("message", (data, isBinary) => {
      clearTimeout(timeout);
      this.putThrough(socket, data, isBinary, noLongerStrange).catch((error: unknown) => {
        this.logger.error("Could not put a call through", error instanceof Error ? error.stack : String(error));
        socket.close(1011);
      });
    });
    socket.once("close", () => {
      clearTimeout(timeout);
      noLongerStrange();
    });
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
    const user = await this.guard.verify(start.data.token).catch((error: unknown) => {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) return null;
      // Nobody can tell right now, so the app calls again.
      throw error;
    });
    if (!user) return signOut(socket, "Not signed in");
    userId = user.id;
    onKnown();

    const refusal = await this.calls.connect(user.id, start.data.callId, voiceOf(start.data), caller, start.data.receivedBytes);
    if (refusal) return socket.close(REFUSED, refusal);
    // They gave up before Dolphin was there.
    if (hasHungUp) return this.calls.hangUp(user.id, caller);
    if (socket.readyState !== WebSocket.OPEN) return this.calls.lose(user.id, caller);

    // A phone that loses its network says nothing, so it is asked.
    let isAlive = true;
    socket.on("pong", () => (isAlive = true));
    const ping = setInterval(() => {
      if (!isAlive) return socket.terminate();
      isAlive = false;
      socket.ping();
    }, PING_MS);
    // The app cannot ask, so it is told that somebody is there, and how much of what it sends arrives.
    const beat = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "beat", heardBytes }));
    }, BEAT_MS);
    socket.once("close", () => {
      clearInterval(ping);
      clearInterval(beat);
      this.calls.lose(user.id, caller);
    });
  }
}

/** Whoever does not answer to that would keep the line for half a minute. */
function signOut(socket: WebSocket, why: string): void {
  socket.close(SIGNED_OUT, why);
  setTimeout(() => socket.terminate(), GOODBYE_MS).unref();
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

function toBuffer(data: RawData): Buffer {
  return Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
}

function parse(data: RawData): unknown {
  try {
    return JSON.parse(String(data));
  } catch {
    return null;
  }
}
