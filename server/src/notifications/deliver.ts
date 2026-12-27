import { setTimeout as delay } from "node:timers/promises";

import { generateRequestDetails } from "web-push";

import type { Device } from "./device.ts";
import { type Notification, NOTIFICATIONS } from "./notification.ts";

const EXPO_URL = "https://exp.host/--/api/v2/push";
const LONGEST_MS = 10_000;
/** What was due yesterday is no news on a phone that comes back from a week without a connection. */
const KEEP_FOR_S = 24 * 3_600;
const RETRY_AFTER_MS = [1_000, 5_000];
const LONGEST_RETRY_AFTER_MS = 30_000;

/**
 * `gone`: the app or the permission is no longer there, so the device is to be forgotten.
 * A phone also gets a receipt, because Expo learns only later whether Apple or Google took it.
 */
export type Delivery =
  | { status: "sent"; receiptId?: string }
  | { status: "gone" }
  | { status: "failed"; reason: string };

/** The keys that browsers know this server by. Without them the web app offers no notifications. */
export function webPushKeys(): { publicKey: string; privateKey: string } | null {
  const publicKey = (process.env.WEB_PUSH_PUBLIC_KEY ?? "").trim();
  const privateKey = (process.env.WEB_PUSH_PRIVATE_KEY ?? "").trim();
  return publicKey && privateKey ? { publicKey, privateKey } : null;
}

/** Shows a notification on one device. It is only a hint, so it never throws. `signal` ends the waiting, not a request. */
export async function deliver(device: Device, notification: Notification, signal: AbortSignal): Promise<Delivery> {
  try {
    return device.platform === "web"
      ? await sendToBrowser(device, notification, signal)
      : await sendToPhone(device.token, notification, signal);
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
}

interface Ticket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}

async function sendToPhone(to: string, { kind, title, body, url, tag }: Notification, signal: AbortSignal): Promise<Delivery> {
  const { channelId, priority, level } = NOTIFICATIONS[kind];
  const message = {
    to,
    title,
    body,
    data: { url },
    sound: "default",
    ttl: KEEP_FOR_S,
    priority,
    channelId,
    interruptionLevel: level,
    // Android goes by the first of these and iOS by the second.
    tag,
    collapseId: tag,
  };
  const response = await postToExpo("send", [message], signal);
  if (!response.ok) return { status: "failed", reason: await describe(response) };
  const { data: [ticket] = [] } = (await response.json()) as { data?: Ticket[] };
  if (ticket?.status === "ok") return { status: "sent", receiptId: ticket.id };
  const reason = ticket?.details?.error ?? ticket?.message ?? "no answer";
  return reason === "DeviceNotRegistered" ? { status: "gone" } : { status: "failed", reason };
}

/** What Apple and Google said later. The ones that Expo does not know yet are left out. */
export async function readReceipts(ids: string[], signal: AbortSignal): Promise<Map<string, { error: string | null }>> {
  const response = await postToExpo("getReceipts", { ids }, signal);
  if (!response.ok) throw new Error(await describe(response));
  const { data = {} } = (await response.json()) as { data?: Record<string, Ticket> };
  return new Map(
    Object.entries(data).map(([id, { status, message, details }]) => [
      id,
      { error: status === "ok" ? null : (details?.error ?? message ?? "unknown") },
    ]),
  );
}

function postToExpo(path: string, body: object, signal: AbortSignal): Promise<Response> {
  const accessToken = (process.env.EXPO_ACCESS_TOKEN ?? "").trim();
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    ...(accessToken && { authorization: `Bearer ${accessToken}` }),
  };
  return post(`${EXPO_URL}/${path}`, { headers, body: JSON.stringify(body) }, signal);
}

async function sendToBrowser(
  { token, webKeys }: Extract<Device, { platform: "web" }>,
  { kind, title, body, url, tag }: Notification,
  signal: AbortSignal,
): Promise<Delivery> {
  const keys = webPushKeys();
  if (!keys) return { status: "failed", reason: "WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY are not set" };
  const request = generateRequestDetails({ endpoint: token, keys: webKeys }, JSON.stringify({ title, body, url, tag }), {
    vapidDetails: { ...keys, subject: contact() },
    TTL: KEEP_FOR_S,
    urgency: NOTIFICATIONS[kind].priority,
    // At most 32 letters and digits, which is a UUID without its dashes.
    topic: tag.replaceAll("-", "").slice(0, 32),
  });
  const headers = Object.fromEntries(
    Object.entries(request.headers).flatMap(([name, value]) => (name === "Content-Length" ? [] : [[name, String(value)]])),
  );
  const response = await post(token, { headers, body: new Uint8Array(request.body) }, signal);
  if (response.ok) return { status: "sent" };
  if (response.status === 404 || response.status === 410) return { status: "gone" };
  return { status: "failed", reason: await describe(response) };
}

/** Whom a push service can turn to about our messages. Apple refuses one that is on localhost. */
function contact(): string {
  const website = (process.env.WEB_APP_URL ?? "").trim();
  return website.startsWith("https://") ? website : "https://example.com";
}

/** Tries again when the other side is away or busy. A message that comes twice takes its own place, by its tag. */
async function post(url: string, init: { headers: Record<string, string>; body: BodyInit }, signal: AbortSignal): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    const waitMs = RETRY_AFTER_MS[attempt];
    const isLast = waitMs === undefined || signal.aborted;
    let askedToWaitMs = 0;
    try {
      const response = await fetch(url, { ...init, method: "POST", redirect: "error", signal: AbortSignal.timeout(LONGEST_MS) });
      const isPassing = response.status === 429 || response.status >= 500;
      if (!isPassing || isLast) return response;
      askedToWaitMs = (Number(response.headers.get("retry-after")) || 0) * 1_000;
      await response.body?.cancel();
    } catch (error) {
      if (isLast) throw error;
    }
    const pause = Math.max(waitMs * (0.5 + Math.random()), Math.min(askedToWaitMs, LONGEST_RETRY_AFTER_MS));
    // A server that stops tries once more, right away.
    await delay(pause, undefined, { signal }).catch(() => {});
  }
}

async function describe(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  return `status ${response.status}: ${text.slice(0, 200)}`;
}
