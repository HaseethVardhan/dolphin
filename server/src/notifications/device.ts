import { z } from "zod";

/**
 * The services through which browsers get their messages. The server sends to whatever address an app gives it, so
 * any other could make it send to a machine that only the server can reach.
 */
const PUSH_SERVICES = [
  /^fcm\.googleapis\.com$/,
  /^jmt17\.google\.com$/,
  /^(?:[\w-]+\.)*push\.services\.mozilla\.com$/,
  /^(?:[\w-]+\.)*push\.apple\.com$/,
  /^(?:[\w-]+\.)*notify\.windows\.com$/,
];

function isPushService(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port, username } = new URL(address);
  return protocol === "https:" && port === "" && username === "" && PUSH_SERVICES.some((service) => service.test(hostname));
}

const base64Url = (min: number, max: number) => z.string().min(min).max(max).regex(/^[\w-]+=*$/);

/** With these a message is encrypted, so that only this browser can read it. */
export const webKeysSchema = z.object({ p256dh: base64Url(80, 100), auth: base64Url(16, 40) });

export const deviceSchema = z.discriminatedUnion("platform", [
  z.object({
    platform: z.enum(["android", "ios"]),
    token: z.string().max(200).regex(/^Expo(?:nent)?PushToken\[[^\]\s]+\]$/),
  }),
  z.object({
    platform: z.literal("web"),
    token: z.string().max(1_000).refine(isPushService, "This is not a push service of a browser."),
    webKeys: webKeysSchema,
  }),
]);
export type Device = z.infer<typeof deviceSchema>;
