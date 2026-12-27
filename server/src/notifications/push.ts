import { Logger } from "@nestjs/common";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const LONGEST_MS = 10_000;

export interface PushMessage {
  title: string;
  body: string;
  data: Record<string, unknown>;
  /** Android keeps a message until the phone is picked up, unless it is high. */
  priority?: "high";
  /** The app has to make it first, or Android shows nothing. */
  channelId?: "reminders";
}

/** What Expo says of each message, in the same order. */
interface Answer {
  data?: { status: string; details?: { error?: string } }[];
}

const logger = new Logger("Push");

/**
 * Shows a message on the user's phones. It is only a hint, so when it does not get there, nothing else fails.
 * Gives the tokens of phones that no longer have the app, to be deleted.
 */
export async function sendPush(tokens: string[], message: PushMessage): Promise<string[]> {
  if (tokens.length === 0) return [];
  const accessToken = (process.env.EXPO_ACCESS_TOKEN ?? "").trim();
  try {
    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(accessToken && { authorization: `Bearer ${accessToken}` }),
      },
      body: JSON.stringify(tokens.map((to) => ({ to, ...message, sound: "default" }))),
      signal: AbortSignal.timeout(LONGEST_MS),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      logger.warn(`Expo push failed (${response.status}): ${text.slice(0, 200)}`);
      return [];
    }
    const { data = [] } = (await response.json()) as Answer;
    const errors = data.map(({ status, details }) => (status === "error" ? (details?.error ?? "unknown") : null));
    const isGone = (error: string | null | undefined) => error === "DeviceNotRegistered";
    const others = errors.filter((error) => error && !isGone(error));
    if (others.length > 0) logger.warn(`Expo did not take a push: ${others.join(", ")}`);
    return tokens.filter((_, index) => isGone(errors[index]));
  } catch (error) {
    logger.warn(`Expo push error: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}
