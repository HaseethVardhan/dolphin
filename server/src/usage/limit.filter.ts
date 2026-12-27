import type { ServerResponse } from "node:http";

import { type ArgumentsHost, Catch, type ExceptionFilter } from "@nestjs/common";

import { LimitReached, Paused } from "./limits.ts";

/** Says when to come back, also to whoever does not read the body. */
@Catch(LimitReached, Paused)
export class LimitFilter implements ExceptionFilter {
  catch(error: LimitReached | Paused, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ServerResponse>();
    const until = error instanceof Paused ? error.until?.toISOString() : error.limit.resetsAt;
    if (until) response.setHeader("Retry-After", Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 1_000)));
    response.writeHead(error.getStatus(), { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(error.getResponse()));
  }
}
