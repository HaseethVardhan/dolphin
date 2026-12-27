import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";

import {
  type BeforeApplicationShutdown,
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
import { watch } from "../pulse/pulse.ts";
import { type Caller, CallService } from "./call.service.ts";
import { voiceOf, voiceSchema } from "./voices.ts";

const PATH = "/calls";
/** One second of sound from a microphone. The app sends much less at once. */
const MOST_BYTES = 32_000;
const SIGN_IN_MS = 8_000;
const PING_MS = 15_000;
/** The app has to wait for longer than this before it calls again. */
const REFUSED = 4000;
const SIGNED_OUT = 4001;

const startSchema = voiceSchema.extend({ type: z.literal("start"), token: z.string().min(1), callId: z.uuid(), hasCaptions: z.boolean().default(false) });
const messageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mute"), isMuted: z.boolean() }),
  voiceSchema.extend({ type: z.literal("voice") }),
  z.object({ type: z.literal("cutIn") }),
  z.object({ type: z.literal("end") }),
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
    if (request.url?.split("?")[0] !== PATH) {
      // Nobody else listens any more, and an error that nobody hears ends the server.
      connection.on("error", () => connection.destroy());
      connection.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      return;
    }
    this.lines.handleUpgrade(request, connection, head, (socket) => this.answer(socket));
  };

  private answer(socket: WebSocket): void {
    socket.on("error", (error) => this.logger.warn(`A line broke: ${error.message}`));
    const timeout = setTimeout(() => socket.close(SIGNED_OUT, "No sign-in"), SIGN_IN_MS);
    socket.once("message", (data, isBinary) => {
      clearTimeout(timeout);
      this.putThrough(socket, data, isBinary).catch((error: unknown) => {
        this.logger.error("Could not put a call through", error instanceof Error ? error.stack : String(error));
        socket.close(1011);
      });
    });
    socket.once("close", () => clearTimeout(timeout));
  }

  private async putThrough(socket: WebSocket, data: RawData, isBinary: boolean): Promise<void> {
    const start = startSchema.safeParse(isBinary ? null : parse(data));
    if (!start.success) return socket.close(SIGNED_OUT, "No sign-in");

    const caller = callerAt(socket, start.data.hasCaptions);
    let userId: string | null = null;
    let hasHungUp = false;
    // Sound can come while the call is being opened, and all but the end of it is said after that.
    socket.on("message", (more, isSound) => {
      const message = isSound ? null : messageSchema.safeParse(parse(more)).data;
      if (message?.type === "end") hasHungUp = true;
      if (!userId) return;
      if (isSound) return this.calls.hear(userId, caller, toBuffer(more));
      if (message?.type === "mute") this.calls.setMuted(userId, caller, message.isMuted);
      if (message?.type === "voice") this.calls.setVoice(userId, caller, voiceOf(message));
      if (message?.type === "cutIn") this.calls.cutIn(userId, caller);
      if (message?.type === "end") this.calls.hangUp(userId, caller);
    });
    const user = await this.guard.verify(start.data.token).catch((error: unknown) => {
      if (error instanceof UnauthorizedException) return null;
      // Nobody can tell right now, so the app calls again.
      throw error;
    });
    if (!user) return socket.close(SIGNED_OUT, "Not signed in");
    userId = user.id;

    const refusal = await this.calls.connect(user.id, start.data.callId, voiceOf(start.data), caller);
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
    socket.once("close", () => {
      clearInterval(ping);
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
      if (isSaved) socket.close(1000);
    },
    onSaved: () => socket.close(1000),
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
