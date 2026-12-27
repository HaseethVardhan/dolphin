import type { IncomingMessage, ServerResponse } from "node:http";

import {
  type BeforeApplicationShutdown,
  HttpStatus,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  PayloadTooLargeException,
} from "@nestjs/common";

import type { AuthenticatedUser } from "../auth/decorators/current-user.decorator.ts";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";
import { count } from "../pulse/pulse.ts";
import { isUnlimited } from "../usage/limits.ts";
import { Buckets } from "./buckets.ts";
import { NotSoFast } from "./not-so-fast.ts";

type Request = IncomingMessage & { path: string; ip?: string; user?: AuthenticatedUser };

/** For everyone, and none of them takes a body. */
const PUBLIC = ["GET /", "GET /health", "GET /connectors/verify", "POST /reminders/due"];
const STREAM = /^\/chat\/replies\/[^/]+\/events$/;
const MOST_STREAMS = 10;
const TIDY_EVERY_MS = 60_000;
/** How long somebody may go on sending what nobody will read. */
const MOST_LEFT_OVER_MS = 10_000;

/** How often one user may ask for something in a short time. What they may do in a day is up to `UsageService`. */
interface Pace {
  methods?: string[];
  path?: RegExp;
  buckets: Buckets;
  /** How it is refused, when not with 429. */
  status?: HttpStatus;
}

/**
 * Three devices of one user, each with work under way and a stream that is held back, ask 4 times a second. All of this
 * leaves room for that. The first that fits counts, and it alone: who has asked for too much can still stop something, say
 * no to it, or delete it.
 */
const paces = (): Pace[] => [
  { methods: ["DELETE"], buckets: new Buckets(60, 5) },
  { path: /^\/chat\/(replies\/[^/]+\/(pause|approvals\/[^/]+)|work\/stop)$/, buckets: new Buckets(60, 5) },
  // Each starts an answer. The app sends a message up to 4 times when the network is poor.
  { methods: ["POST"], path: /^\/chat\/(messages|replies\/[^/]+\/(resume|replace))$/, buckets: new Buckets(20, 1 / 4) },
  // The app that people have takes 429 for "no more files today", and 503 for "try again".
  {
    methods: ["PUT"],
    path: /^\/chat\/attachments\//,
    buckets: new Buckets(30, 1 / 3),
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  // A chat full of photos loads all of them at once.
  { path: /^\/chat\/attachments\//, buckets: new Buckets(100, 5) },
  // Asks Composio about each app that is connected.
  { path: /^\/connectors(\/|$)/, buckets: new Buckets(20, 1 / 3) },
  { path: /^\/notifications\/here$/, buckets: new Buckets(30, 1) },
  // Most of these wait for the lock of the user, and keep a connection to the database meanwhile.
  { methods: ["PATCH", "POST", "PUT"], buckets: new Buckets(30, 1) },
  { buckets: new Buckets(120, 10) },
];

/**
 * Looks at each request before anything of it is read: who it is from, and whether they ask too fast. A stranger could
 * otherwise have the server keep a lot of half-sent requests, until its memory is full.
 *
 * Users are never counted by their address, because mobile networks in India put thousands of people behind one.
 */
@Injectable()
export class Gate implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly strangers = new Buckets(60, 1);
  private readonly paces = paces();
  /** How many replies each user watches at the same time. */
  private readonly streams = new Map<string, number>();
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(SupabaseAuthGuard) private readonly guard: SupabaseAuthGuard) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      for (const buckets of [this.strangers, ...this.paces.map((pace) => pace.buckets)]) buckets.tidy();
    }, TIDY_EVERY_MS);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  readonly handle = async (request: Request, response: ServerResponse, next: (error?: unknown) => void): Promise<void> => {
    try {
      await this.look(request, response);
    } catch (error) {
      count("refused");
      endSoon(request, response);
      return next(error);
    }
    next();
  };

  private async look(request: Request, response: ServerResponse): Promise<void> {
    // Express takes both for the same.
    const path = request.path.toLowerCase().replace(/\/+$/, "") || "/";
    const method = request.method === "HEAD" ? "GET" : (request.method ?? "");
    if (PUBLIC.includes(`${method} ${path}`)) {
      if (lengthOf(request) > 0) throw new PayloadTooLargeException();
      return requireTurn(this.strangers, networkOf(request.ip));
    }

    // A bad token is always told so and never counted. That costs no more than saying that it was too fast, and an app
    // whose token has run out has to hear it.
    request.user = await this.guard.userOf(request.headers.authorization);
    const { id: userId } = request.user;
    if (isUnlimited(userId)) return;
    const pace = this.paces.find((one) => (one.methods?.includes(method) ?? true) && (one.path?.test(path) ?? true));
    if (pace) requireTurn(pace.buckets, userId, pace.status);
    if (STREAM.test(path)) this.countStream(userId, response);
  }

  /** The app asks for the reply now and then instead when it gets no stream. */
  private countStream(userId: string, response: ServerResponse): void {
    const open = this.streams.get(userId) ?? 0;
    if (open >= MOST_STREAMS) throw new NotSoFast(5);
    this.streams.set(userId, open + 1);
    response.once("close", () => {
      const left = (this.streams.get(userId) ?? 1) - 1;
      if (left > 0) this.streams.set(userId, left);
      else this.streams.delete(userId);
    });
  }
}

function requireTurn(buckets: Buckets, key: string, status?: HttpStatus): void {
  const seconds = buckets.take(key);
  if (seconds > 0) throw new NotSoFast(seconds, status);
}

/** Whoever has one IPv6 address has all that begin with the same four groups. An IPv4 address has no colon. */
function networkOf(address = ""): string {
  return address.split(":", 4).join(":");
}

/** How much is to come, and without end when it is not said. */
function lengthOf({ headers }: IncomingMessage): number {
  return headers["transfer-encoding"] === undefined ? Number(headers["content-length"] ?? 0) : Number.POSITIVE_INFINITY;
}

/**
 * What still comes of a refused request is thrown away as it comes, and only after a while the connection goes. When it
 * goes at once, whoever is sending a large file never sees the answer, such as that their sign-in has run out.
 */
function endSoon(request: IncomingMessage, response: ServerResponse): void {
  if (request.complete || lengthOf(request) === 0) return;
  response.once("finish", () => {
    const timer = setTimeout(() => request.complete || request.destroy(), MOST_LEFT_OVER_MS);
    request.once("close", () => clearTimeout(timer));
  });
}
