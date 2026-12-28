import { HttpException, HttpStatus } from "@nestjs/common";

/** Not a limit of the day: the app waits these seconds and tries again. So it has no `code`. */
export class NotSoFast extends HttpException {
  constructor(
    readonly seconds: number,
    status = HttpStatus.TOO_MANY_REQUESTS,
  ) {
    super({ statusCode: status, message: "That was very fast. Wait a few seconds, then try again." }, status);
  }
}
