import { monitorEventLoopDelay } from "node:perf_hooks";

import { type BeforeApplicationShutdown, Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";

import { inLastMinute } from "../agent-core/index.ts";
import { pool } from "../prisma/db.ts";
import { counts, sizes } from "./pulse.ts";

const EVERY_MS = 60_000;
const MB = 1024 * 1024;

/**
 * One line in the log each minute, so that an operator can see how the server is, and how it was before something went
 * wrong. It has numbers and nothing else.
 */
@Injectable()
export class PulseService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger("Pulse");
  /** How long something kept all others waiting. */
  private readonly stops = monitorEventLoopDelay({ resolution: 20 });
  private timer: NodeJS.Timeout | undefined;

  onApplicationBootstrap(): void {
    this.stops.enable();
    this.timer = setInterval(() => this.logger.log(this.line()), EVERY_MS);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    clearInterval(this.timer);
    this.stops.disable();
  }

  /** What was counted begins anew with each line. */
  line(): string {
    const { rss, heapUsed, arrayBuffers } = process.memoryUsage();
    const numbers = {
      ...Object.fromEntries([...sizes].map(([name, size]) => [name, size()])),
      model: inLastMinute(),
      refused: counts.get("refused") ?? 0,
      mistakes: counts.get("mistakes") ?? 0,
      ...(pool && { connections: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount }),
      memoryMb: Math.round(rss / MB),
      heapMb: Math.round(heapUsed / MB),
      filesMb: Math.round(arrayBuffers / MB),
      longestStopMs: Math.round(this.stops.max / 1e6),
    };
    counts.clear();
    this.stops.reset();
    return Object.entries(numbers)
      .map(([name, number]) => `${name}=${number}`)
      .join(" ");
  }
}
