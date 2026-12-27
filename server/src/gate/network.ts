import type { IncomingMessage } from "node:http";

/** Whoever has one IPv6 address has all that begin with the same four groups. An IPv4 address has no colon. */
export function networkOf(address = ""): string {
  return address.split(":", 4).join(":");
}

/** Who asks for a call. Express says it for everything else. Only Caddy reaches us, and it adds the address of whoever asked it. */
export function addressOf({ socket, headers }: IncomingMessage): string | undefined {
  const isFromHere = /^(?:::ffff:)?127\.|^::1$/.test(socket.remoteAddress ?? "");
  const asked = isFromHere ? String(headers["x-forwarded-for"] ?? "").split(",").at(-1)?.trim() : "";
  return asked || socket.remoteAddress;
}
