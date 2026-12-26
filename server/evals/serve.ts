import "reflect-metadata";

import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

import { NestFactory } from "@nestjs/core";

import { startSignIn } from "../src/testing/sign-in.ts";

/**
 * The real chat server with the real model and search, but with its own sign-in, for trying things out
 * in a browser. `.agents/skills/verify-dolphin` starts it with a database of its own.
 *
 * `PORT` is the server. The port after it hands out a session for a new user with each request.
 */
const port = Number(process.env.PORT);
const signIn = await startSignIn();
const { ChatModule } = await import("../src/chat/chat.module.ts");
const app = await NestFactory.create(ChatModule, { forceCloseConnections: true });
app.enableCors();
app.enableShutdownHooks();
await app.listen(port, "127.0.0.1");

createServer(async (_request, response) => {
  const id = randomUUID();
  const lasts = 3_600;
  response.setHeader("content-type", "application/json");
  response.end(
    JSON.stringify({
      access_token: await signIn.signToken(id, `${lasts}s`),
      refresh_token: "none",
      token_type: "bearer",
      expires_in: lasts,
      expires_at: Math.floor(Date.now() / 1000) + lasts,
      user: { id, aud: "authenticated", role: "authenticated", email: "test@example.com", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
    }),
  );
}).listen(port + 1, "127.0.0.1");
