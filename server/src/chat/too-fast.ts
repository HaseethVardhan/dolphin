import type { ServerResponse } from "node:http";

import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus } from "@nestjs/common";

/** The user starts one reply after the other, faster than anybody can read them. It has no `code`, so the app tries again. */
export class TooFast extends HttpException {
  constructor(readonly seconds: number) {
    const message = "That was a lot at once. Wait a moment, then try again.";
    super({ statusCode: HttpStatus.TOO_MANY_REQUESTS, message }, HttpStatus.TOO_MANY_REQUESTS);
  }
}

@Catch(TooFast)
export class TooFastFilter implements ExceptionFilter {
  catch(error: TooFast, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ServerResponse>();
    response.setHeader("Retry-After", error.seconds);
    response.writeHead(error.getStatus(), { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(error.getResponse()));
  }
}
