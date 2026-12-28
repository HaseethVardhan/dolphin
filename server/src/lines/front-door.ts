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

import type { AuthenticatedUser } from "../auth/decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";
import { addressOf, networkOf } from "../gate/network.ts";
import { watch } from "../pulse/pulse.ts";

/** One second of sound from a microphone. The app sends much less at once. */
const MOST_BYTES = 32_000;
const SIGN_IN_MS = 8_000;
/** Then a line that does not say goodbye back is cut. */
export const GOODBYE_MS = 1_000;
/** Lines of people who have not said yet who they are. */
const MOST_STRANGERS = 2_000;
/** Of them, from one network. A mobile network can have thousands of users, and each is a stranger for less than a second. */
const MOST_FROM_ONE_NETWORK = 50;
const PING_MS = 15_000;
const SIGNED_OUT = 4001;
/** The app has to wait for longer than this before it tries again. */
export const REFUSED = 4000;

/** Takes a line from its first message on, which has to say who it is. `onKnown` is for when that is known. */
export type PutThrough = (socket: WebSocket, first: RawData, isBinary: boolean, onKnown: () => void) => Promise<void>;

/**
 * Where the app comes in with a microphone: for a call, or to speak a message. Text messages are JSON, and binary ones are
 * sound, 16 kHz, mono, 16 bit. The token comes in the first message, because addresses end up in logs.
 */
@Injectable()
export class FrontDoor implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(FrontDoor.name);
  private readonly lines = new WebSocketServer({ noServer: true, maxPayload: MOST_BYTES, perMessageDeflate: false });
  private readonly paths = new Map<string, PutThrough>();
  private server: Server | null = null;
  /** How many there are of each network. */
  private readonly strangers = new Map<string, number>();

  constructor(
    @Inject(HttpAdapterHost) private readonly host: HttpAdapterHost,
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

  /** Whoever comes to this path is for `putThrough`. */
  open(path: string, putThrough: PutThrough): void {
    this.paths.set(path, putThrough);
  }

  /** Null when nobody is signed in with it. Throws when nobody can tell right now, so the app tries again. */
  async userOf(token: string): Promise<AuthenticatedUser | null> {
    return this.guard.verify(token).catch((error: unknown) => {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) return null;
      throw error;
    });
  }

  private readonly onUpgrade = (request: IncomingMessage, connection: Duplex, head: Buffer): void => {
    const network = networkOf(addressOf(request));
    const putThrough = this.paths.get(request.url?.split("?")[0] ?? "");
    const refusal = !putThrough ? "404 Not Found" : this.areTooMany(network) ? "503 Service Unavailable" : null;
    if (!putThrough || refusal) {
      // Nobody else listens any more, and an error that nobody hears ends the server.
      connection.on("error", () => connection.destroy());
      connection.end(`HTTP/1.1 ${refusal}\r\nConnection: close\r\n\r\n`);
      return;
    }
    this.lines.handleUpgrade(request, connection, head, (socket) => this.answer(socket, network, putThrough));
  };

  private areTooMany(network: string): boolean {
    const all = [...this.strangers.values()].reduce((sum, count) => sum + count, 0);
    return all >= MOST_STRANGERS || (this.strangers.get(network) ?? 0) >= MOST_FROM_ONE_NETWORK;
  }

  private answer(socket: WebSocket, network: string, putThrough: PutThrough): void {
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
      putThrough(socket, data, isBinary, noLongerStrange).catch((error: unknown) => {
        this.logger.error("Could not put somebody through", error instanceof Error ? error.stack : String(error));
        socket.close(1011);
      });
    });
    socket.once("close", () => {
      clearTimeout(timeout);
      noLongerStrange();
    });
  }
}

/** A phone that loses its network says nothing, so it is asked, and cut off when it does not answer. */
export function keepAsking(socket: WebSocket): void {
  let isAlive = true;
  socket.on("pong", () => (isAlive = true));
  const ping = setInterval(() => {
    if (!isAlive) return socket.terminate();
    isAlive = false;
    socket.ping();
  }, PING_MS);
  socket.once("close", () => clearInterval(ping));
}

/** Whoever does not answer to that would keep the line for half a minute. */
export function signOut(socket: WebSocket, why: string): void {
  socket.close(SIGNED_OUT, why);
  setTimeout(() => socket.terminate(), GOODBYE_MS).unref();
}

export function toBuffer(data: RawData): Buffer {
  return Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
}

export function parse(data: RawData): unknown {
  try {
    return JSON.parse(String(data));
  } catch {
    return null;
  }
}
