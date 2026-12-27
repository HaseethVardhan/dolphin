import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { AppModule } from "./app.module.ts";
import { Gate } from "./gate/gate.ts";

/** The longest message has 20,000 characters, and none takes more than 6 bytes. Files do not come this way. */
const LARGEST_BODY = "200kb";
/** Longer than Caddy keeps a connection, or it sends a request into one that we have just closed. */
const KEEP_CONNECTION_MS = 130_000;

/** The whole server, before it listens. The order matters: nothing of a request is read before the gate has seen it. */
export async function createApp(options: { logger?: false } = {}): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    ...options,
    bodyParser: false,
    // Open chat streams would otherwise keep a server that is told to stop from stopping.
    forceCloseConnections: true,
  });
  // Only Caddy reaches us, and it says who asked.
  app.set("trust proxy", "loopback");
  app.disable("x-powered-by");
  // Any website may ask, because no browser sends a token by itself. Without `maxAge` it asks twice for everything.
  app.enableCors({ maxAge: 7_200, exposedHeaders: ["Retry-After"] });
  app.use(app.get(Gate).handle);
  app.useBodyParser("json", { limit: LARGEST_BODY });
  app.getHttpServer().keepAliveTimeout = KEEP_CONNECTION_MS;
  return app;
}
