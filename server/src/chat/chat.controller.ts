import type { ServerResponse } from "node:http";

import {
  BadRequestException,
  Body,
  Controller,
  Logger,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";

import { type AgentEvent, runAgent } from "../agent-core/index.ts";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.ts";

type ChatStreamEvent =
  | { type: "text"; text: string }
  | { type: "tool-started"; id: string; tool: string }
  | { type: "tool-finished"; id: string }
  | { type: "tool-failed"; id: string }
  | { type: "finished" }
  | { type: "failed" };

const KEEP_ALIVE_MS = 15_000;

const chatRequestSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1) }))
    .min(1)
    .max(100)
    .refine((messages) => messages.at(-1)?.role === "user", "The last message must be from the user."),
});

@Controller("chat")
@UseGuards(SupabaseAuthGuard)
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  @Post()
  async stream(@Body() body: unknown, @Res() response: ServerResponse): Promise<void> {
    const request = chatRequestSchema.safeParse(body);
    if (!request.success) {
      throw new BadRequestException(z.prettifyError(request.error));
    }

    const connection = new AbortController();
    response.on("close", () => connection.abort());
    response.writeHead(200, {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    });
    response.flushHeaders();
    const keepAlive = setInterval(() => response.write("\n"), KEEP_ALIVE_MS);

    try {
      for await (const event of runAgent({
        history: request.data.messages,
        limits: { attempts: 1 },
        signal: connection.signal,
      })) {
        if (event.type === "cancelled") break;
        if (event.type === "failed") this.logger.error(`Agent run failed: ${event.failure.message}`);
        const streamEvent = toStreamEvent(event);
        if (streamEvent) response.write(`${JSON.stringify(streamEvent)}\n`);
      }
    } finally {
      clearInterval(keepAlive);
      response.end();
    }
  }
}

function toStreamEvent(event: Exclude<AgentEvent, { type: "cancelled" }>): ChatStreamEvent | null {
  switch (event.type) {
    case "text":
      return event;
    case "tool-call":
      return { type: "tool-started", id: event.callId, tool: event.tool };
    case "tool-result":
      return { type: "tool-finished", id: event.callId };
    case "tool-error":
      return { type: "tool-failed", id: event.callId };
    case "finished":
    case "failed":
      return { type: event.type };
    case "step":
    case "rewind":
    case "retrying":
      return null;
  }
}
