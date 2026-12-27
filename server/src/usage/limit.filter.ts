import type { ServerResponse } from "node:http";

import { type ArgumentsHost, Catch, type ExceptionFilter } from "@nestjs/common";

import { LimitReached } from "./limits.ts";

/** Says when to come back, also to whoever does not read the body. */
@Catch(LimitReached)
export class LimitFilter implements ExceptionFilter {
  catch(error: LimitReached, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ServerResponse>();
    const { resetsAt } = error.limit;
    if (resetsAt) response.setHeader("Retry-After", Math.max(1, Math.ceil((Date.parse(resetsAt) - Date.now()) / 1_000)));
    response.writeHead(error.getStatus(), { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(error.getResponse()));
  }
}
