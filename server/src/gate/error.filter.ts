import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import {
  type ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
} from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import { SqlConnectionError } from "@prisma/orm-family-sql/errors";

import { describeError, placeOf, sqlErrorIn } from "../describe-error.ts";
import { count } from "../pulse/pulse.ts";
import { LimitReached, Paused } from "../usage/limits.ts";
import { NotSoFast } from "./not-so-fast.ts";

const BUSY_FOR_S = 2;
/** The database is starting or stopping, has no room for one more, or gave up on a lock or on a query that took too long. */
const PASSING = /^(08|53|57P0|55P03|57014|40)/;
/** It cannot keep a text with a zero in it, half a letter, a number that is too large, or an id that is none. */
const UNREADABLE = /^22/;
const TAKEN = "23505";

type Request = IncomingMessage & { route?: { path?: string } };

/**
 * What everybody who asks hears when something went wrong. Mistakes of ours get a short id, which is in the log as well.
 * Nothing that a user wrote goes into the log.
 */
@Catch()
export class ErrorFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  override catch(error: unknown, host: ArgumentsHost): void {
    const request = host.switchToHttp().getRequest<Request>();
    const response = host.switchToHttp().getResponse<ServerResponse>();
    const answer = this.answerTo(error, request);
    const seconds = secondsToWait(answer);
    // Also for whoever does not read the body.
    if (seconds !== null && !response.headersSent) response.setHeader("Retry-After", seconds);
    super.catch(answer, host);
  }

  private answerTo(error: unknown, request: Request): HttpException {
    if (error instanceof HttpException) return error;
    // They went away in the middle of a file.
    if (request.destroyed && !request.complete) return new BadRequestException("Not all of it arrived.");

    const sql = sqlErrorIn(error);
    const state = sql?.sqlState ?? "";
    if (sql && (SqlConnectionError.is(sql) || PASSING.test(state))) {
      this.logger.warn(`${placeIn(request)}: ${describeError(error)}`);
      return new NotNow();
    }
    if (UNREADABLE.test(state)) return new BadRequestException("Something in this cannot be read.");
    if (state === TAKEN) return new ConflictException("This is there already.");

    count("mistakes");
    const id = randomUUID().slice(0, 8);
    this.logger.error(`${id} ${placeIn(request)}: ${describeError(error)}`, placeOf(error));
    return new InternalServerErrorException({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: "Something went wrong on our side. Try again in a moment.",
      id,
    });
  }
}

/** The database is away or has too much to do. */
class NotNow extends HttpException {
  constructor() {
    const status = HttpStatus.SERVICE_UNAVAILABLE;
    super({ statusCode: status, message: "Dolphin is very busy. Try again in a moment." }, status);
  }
}

function secondsToWait(answer: HttpException): number | null {
  if (answer instanceof NotSoFast) return answer.seconds;
  if (answer instanceof NotNow) return BUSY_FOR_S;
  const until = answer instanceof Paused ? answer.until : answer instanceof LimitReached && answer.limit.resetsAt;
  return until ? Math.max(1, Math.ceil((new Date(until).getTime() - Date.now()) / 1_000)) : null;
}

/** The route, without the ids in it. */
function placeIn({ method, route }: Request): string {
  return `${method} ${route?.path ?? "(no route)"}`;
}
