import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { type WebSocket, WebSocketServer } from "ws";

/** Stands in for the ears and the voice of Sarvam. It hears what the test says, and speaks a tenth of a second for each sentence. */
export async function startSpeech() {
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await once(server, "listening");
  process.env.SARVAM_API_KEY = "test-key";
  // With a key it would be asked, and it is not part of this.
  process.env.SARVAM_DECISIONS_URL = "off";
  process.env.SARVAM_SPEECH_URL = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;

  let ears: WebSocket | null = null;
  let voices = 0;
  const spoken: string[] = [];
  server.on("connection", (socket, request) => {
    if (request.url?.startsWith("/speech-to-text")) {
      ears = socket;
      socket.on("message", (data, isBinary) => {
        if (!isBinary && String(data).includes("ping")) socket.send(JSON.stringify({ event: "pong" }));
      });
      return;
    }
    voices += 1;
    socket.on("message", (data) => {
      const { type, data: part } = JSON.parse(String(data)) as { type: string; data?: { text?: string } };
      if (type === "text") spoken.push(part?.text ?? "");
      if (type !== "flush") return;
      socket.send(JSON.stringify({ type: "audio", data: { audio: Buffer.alloc(4_800).toString("base64") } }));
      socket.send(JSON.stringify({ type: "event", data: { event_type: "final" } }));
    });
  });

  return {
    spoken,
    /** How often somebody opened a line to the voice. */
    voices: () => voices,
    /** The user says this to whoever listens. */
    hear: (text: string) => {
      const events = [{ event: "vad.speech_start" }, { event: "transcript.partial", text }, { event: "vad.speech_end" }, { event: "transcript.final", text }];
      for (const event of events) ears?.send(JSON.stringify(event));
    },
    stop: () => {
      for (const socket of server.clients) socket.terminate();
      server.close();
    },
  };
}
