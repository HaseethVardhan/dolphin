import { WebSocket } from "ws";

export const RATE = 16_000;

/** Somebody who says this, in the format that the app sends: 16 kHz, mono, 16 bit. */
export function voiceOf(text: string, language: string, speaker = "simran_enhi_customer"): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const socket = new WebSocket("wss://api.sarvam.ai/text-to-speech/ws?model=bulbul:v4-flash&send_completion_event=true", {
      headers: { "api-subscription-key": process.env.LLM_API_KEY },
    });
    socket.on("error", reject);
    socket.on("open", () => {
      socket.send(JSON.stringify({ type: "config", data: { language_code: language, speaker, output_audio_codec: "linear16", speech_sample_rate: RATE } }));
      socket.send(JSON.stringify({ type: "text", data: { text } }));
      socket.send(JSON.stringify({ type: "flush" }));
    });
    socket.on("message", (data) => {
      const { type, data: part } = JSON.parse(String(data));
      if (type === "audio") chunks.push(Buffer.from(part.audio, "base64"));
      if (type === "event") {
        socket.close();
        resolve(Buffer.concat(chunks));
      }
      if (type === "error") reject(new Error(part.message));
    });
  });
}
