import { setTimeout as delay } from "node:timers/promises";

import { Composio } from "@composio/core";
import { Inject, Injectable, Logger } from "@nestjs/common";

import { RUPEES_FOR_A_DOLLAR } from "../agent-core/providers/costs.ts";
import { LIMITS } from "../usage/limits.ts";
import { UsageService } from "../usage/usage.service.ts";
import { ConnectorError } from "./connector-error.ts";

const REQUEST_MS = 15_000;
/** Shorter than the runtime waits for a tool, so that we are the ones who say what happened. */
const TOOL_MS = 45_000;
/** Composio says a moment after the user is back that the account can be used. */
const ACTIVE_TRIES = 8;
const ACTIVE_WAIT_MS = 750;
const LONGEST_REASON = 300;
/** A model that goes through a whole mailbox would use up the day of the user in one reply. */
const MOST_IN_A_REPLY = 40;
/** What a call costs on their paid plan, in dollars. */
const PRICE = 0.001;
/** The app may have done it all the same: it did not answer in time, or something broke on its side. */
const UNCLEAR = /time[d ]?.?out|\b50\d (?:server|internal|bad|service|gateway)|internal (?:server )?error|backend ?error|(?:service|temporarily) unavailable|connection (?:reset|aborted|closed)|socket hang ?up/i;

type AccountState = "active" | "pending" | "ended";

/** Whose app it is, with the id that Composio gave the account. */
export interface Account {
  userId: string;
  accountId: string;
  /** What this reply has looked up so far. Without it nothing is refused: the user has agreed to it, or connects the app. */
  reply?: { lookUps: number };
  /** The user did not ask for it, so it is not taken from their day. */
  isOurs?: boolean;
}

export interface ToolCall extends Account {
  tool: string;
  version: string;
  input: Record<string, unknown>;
  /** Such a call is never made twice, and when nobody knows how it ended, we say so. */
  isWrite?: boolean;
}

/**
 * The only file that knows Composio, which signs users in to their other apps and keeps the keys to them.
 * We only keep the id that it gives an account.
 */
@Injectable()
export class ComposioService {
  private readonly logger = new Logger(ComposioService.name);
  private composio: Composio | undefined;
  private readonly authConfigs = new Map<string, Promise<string>>();

  constructor(@Inject(UsageService) private readonly usage: UsageService) {}

  isConfigured(): boolean {
    return keyOf() !== "";
  }

  /** The page where the user agrees. It leads back to `callbackUrl`, with `status` added. */
  async startLink(userId: string, toolkit: string, callbackUrl: string): Promise<{ url: string; accountId: string }> {
    return this.ask("startLink", async (composio) => {
      const authConfig = await this.authConfigOf(composio, toolkit);
      // One that was agreed to but never finished must not stand in the way of a new one.
      const link = await composio.connectedAccounts.link(userId, authConfig, { callbackUrl, allowMultiple: true }, within(REQUEST_MS));
      if (!link.redirectUrl) throw new Error("Composio gave no address to sign in at");
      return { url: link.redirectUrl, accountId: link.id };
    });
  }

  /** The account that `sessionUri` is about. Composio refuses when another user began it, and after ten minutes. */
  async completeAuth(userId: string, sessionUri: string): Promise<string> {
    return this.ask("completeAuth", async (composio) => {
      try {
        const { connectedAccountId } = await composio.connectedAccounts.completeAuth({ userId, sessionUri }, within(REQUEST_MS));
        return connectedAccountId;
      } catch (error) {
        const status = statusOf(error);
        if (status !== 400 && status !== 404) throw error;
        throw new ConnectorError("not_finished", "That took too long. Connect it again.", { cause: error });
      }
    });
  }

  async stateOf(accountId: string, timeoutMs = REQUEST_MS): Promise<AccountState> {
    return this.ask("stateOf", async (composio) => {
      try {
        const { status, isDisabled } = await composio.connectedAccounts.get(accountId, within(timeoutMs));
        if (status === "ACTIVE") return isDisabled ? "ended" : "active";
        return status === "INITIALIZING" || status === "INITIATED" ? "pending" : "ended";
      } catch (error) {
        if (statusOf(error) === 404) return "ended";
        throw error;
      }
    });
  }

  async waitUntilActive(accountId: string): Promise<boolean> {
    for (let tries = 1; ; tries++) {
      const state = await this.stateOf(accountId);
      if (state !== "pending" || tries === ACTIVE_TRIES) return state === "active";
      await delay(ACTIVE_WAIT_MS);
    }
  }

  /**
   * Has Composio forget the account. Google still lists Composio among the apps of the user: taking it off there
   * would also end every other connection of the same person, such as the new one that this makes way for.
   */
  async forget(accountId: string): Promise<void> {
    await this.ask("forget", async (composio) => {
      try {
        await composio.connectedAccounts.delete(accountId, within(REQUEST_MS));
      } catch (error) {
        if (statusOf(error) !== 404) throw error;
      }
    });
  }

  /** Takes it off the list at Google too, for when the user wants to be rid of it. Says whether that worked. */
  async revoke(accountId: string): Promise<boolean> {
    return this.ask("revoke", async (composio) => {
      try {
        await composio.connectedAccounts.revoke(accountId, within(REQUEST_MS));
        return true;
      } catch (error) {
        // It let nobody in any more, or was gone already.
        return statusOf(error) === 409 || statusOf(error) === 404;
      }
    });
  }

  /** Every call to an app goes through here. What the user has agreed to is always done, however much they have used. */
  async run(call: ToolCall): Promise<unknown> {
    const composio = this.connect();
    if (!call.isWrite) await this.refuseTooMuch(call);
    const startedAt = Date.now();
    try {
      const { successful, data, error } = await composio.tools.execute(
        call.tool,
        { userId: call.userId, connectedAccountId: call.accountId, version: call.version, arguments: call.input },
        within(TOOL_MS),
      );
      if (!call.isOurs) this.usage.add(call.userId, { appCalls: 1, cost: PRICE * RUPEES_FOR_A_DOLLAR * LIMITS.cost.unit });
      if (!successful) throw new RefusedError(error ?? "It did not work.", statusIn(data));
      this.logger.log(`${call.tool} took ${Date.now() - startedAt} ms`);
      return data;
    } catch (error) {
      this.logger.warn(`${call.tool} failed after ${Date.now() - startedAt} ms: ${describe(error)}`);
      throw await this.explain(error, call);
    }
  }

  private async refuseTooMuch({ userId, reply }: ToolCall): Promise<void> {
    if (!reply) return;
    reply.lookUps += 1;
    if (reply.lookUps > MOST_IN_A_REPLY) {
      throw new ConnectorError("busy", "You have looked into the user's apps as often as one reply allows. Answer now with what you have, and say what is missing.");
    }
    // A limit must not be what stops Dolphin, so nothing is refused when nobody can say what was used.
    const budget = await this.usage.budgetFor(userId).catch(() => null);
    if (!budget || budget.left("appCalls") > 0) return;
    throw new ConnectorError("busy", "Dolphin has looked into the user's apps as often as one day allows. Do not try again. Tell them that it can again after midnight.");
  }

  private async explain(error: unknown, { accountId, isWrite }: ToolCall): Promise<ConnectorError> {
    const status = statusOf(error);
    const isRefused = error instanceof RefusedError && !UNCLEAR.test(error.message) && (status ?? 0) < 500;
    if (isRefused && /storage ?quota/i.test(error.message)) {
      return new ConnectorError("invalid", "The user's Google storage is full, so nothing can be added before they make room.", { cause: error });
    }
    if (status === 429 || (isRefused && /rate.?limit|quota|too many requests/i.test(error.message))) {
      return new ConnectorError("busy", "Too much was asked of it just now. Try again in a minute.", { cause: error });
    }
    // The words for an ended sign-in differ from app to app, so we ask instead of reading them.
    if ((await this.stateOf(accountId).catch(() => "active")) === "ended") {
      return new ConnectorError("reconnect", "The account has to be connected again, under Connections.", { cause: error });
    }
    if (isRefused) return new ConnectorError("invalid", error.message.slice(0, LONGEST_REASON), { cause: error });
    const wasRejected = status !== undefined && status < 500;
    return isWrite && !wasRejected
      ? new ConnectorError("uncertain", "It is not known whether this was done.", { cause: error })
      : new ConnectorError("unavailable", "It cannot be reached right now.", { cause: error });
  }

  /** The way in that Composio looks after itself, unless the environment names another one. */
  private authConfigOf(composio: Composio, toolkit: string): Promise<string> {
    const chosen = (process.env[`COMPOSIO_${toolkit.toUpperCase()}_AUTH_CONFIG_ID`] ?? "").trim();
    if (chosen) return Promise.resolve(chosen);
    const known = this.authConfigs.get(toolkit);
    if (known) return known;
    const found = findAuthConfig(composio, toolkit);
    this.authConfigs.set(toolkit, found);
    found.catch(() => this.authConfigs.delete(toolkit));
    return found;
  }

  private async ask<T>(what: string, request: (composio: Composio) => Promise<T>): Promise<T> {
    const composio = this.connect();
    try {
      return await request(composio);
    } catch (error) {
      if (error instanceof ConnectorError) throw error;
      const status = statusOf(error);
      this.logger.error(`${what} failed: ${describe(error)}`);
      throw status === 401 || status === 403
        ? new ConnectorError("not_configured", "Connections are not set up on this server.", { cause: error })
        : new ConnectorError("unavailable", "Connections cannot be reached right now. Try again in a minute.", { cause: error });
    }
  }

  private connect(): Composio {
    if (!this.isConfigured()) throw new ConnectorError("not_configured", "Connections are not set up on this server.");
    return (this.composio ??= new Composio({ apiKey: keyOf(), allowTracking: false }));
  }
}

/** Composio reached the app, and the app said no. */
class RefusedError extends Error {
  /** What the app answered, when Composio says so. */
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

function statusIn(data: Record<string, unknown> | undefined): number | undefined {
  return typeof data?.status_code === "number" ? data.status_code : undefined;
}

async function findAuthConfig(composio: Composio, toolkit: string): Promise<string> {
  const { items } = await composio.authConfigs.list({ toolkit, isComposioManaged: true }, within(REQUEST_MS));
  const usable = items.find(({ status }) => status === "ENABLED");
  if (usable) return usable.id;
  const made = await composio.authConfigs.create(
    toolkit,
    { type: "use_composio_managed_auth", name: `Dolphin ${toolkit}` },
    within(REQUEST_MS),
  );
  return made.id;
}

function keyOf(): string {
  return (process.env.COMPOSIO_API_KEY ?? "").trim();
}

function within(ms: number): { signal: AbortSignal } {
  return { signal: AbortSignal.timeout(ms) };
}

/** The SDK wraps what the server answered, sometimes more than once. */
function statusOf(error: unknown): number | undefined {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    const { status } = at as { status?: unknown };
    if (typeof status === "number") return status;
  }
  return undefined;
}

/** Without what the app answered, which can hold words of the user. */
function describe(error: unknown): string {
  if (error instanceof RefusedError) return "the app refused it";
  const status = statusOf(error);
  const name = error instanceof Error ? error.name : "unknown";
  return status === undefined ? name : `${name}, status ${status}`;
}
