import { Controller, Get, HttpStatus, Logger, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";

import { describeError } from "./describe-error.ts";
import { pool } from "./prisma/db.ts";
import { lookAtTables } from "./prisma/tables.ts";

/** Anyone may ask, so the database hears of it no more often than this. */
const KEPT_FOR_MS = 5_000;
const LONGEST_MS = 3_000;

@Controller()
export class AppController {
  private readonly logger = new Logger(AppController.name);
  private last: { at: number; isWell: Promise<boolean> } | null = null;

  @Get()
  getRoot() {
    return {};
  }

  /** Whether the server can work. Deploys wait for it, and whoever watches over the server asks it now and then. */
  @Get("health")
  async health(@Res() response: ServerResponse): Promise<void> {
    if (!this.last || Date.now() - this.last.at > KEPT_FOR_MS) this.last = { at: Date.now(), isWell: this.look() };
    const isWell = await this.last.isWell;
    response.writeHead(isWell ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(JSON.stringify({ isWell }));
  }

  private async look(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`No answer in ${LONGEST_MS} ms`)), LONGEST_MS);
    });
    try {
      if (!pool) throw new Error("There is no database");
      const { areHidden } = await Promise.race([lookAtTables(pool), tooLate]);
      if (areHidden) throw new Error("The tables belong to somebody else");
      return true;
    } catch (error) {
      this.logger.warn(`Not well: ${describeError(error)}`);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
