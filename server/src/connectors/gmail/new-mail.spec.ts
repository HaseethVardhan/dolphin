import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it, mock } from "node:test";

import { startChatApp } from "../../testing/chat-app.ts";
import { startComposio } from "../../testing/composio-server.ts";

const MINUTE = 60_000;

describe("new mail alerts", () => {
  let chat: Awaited<ReturnType<typeof startChatApp>>;
  let composio: Awaited<ReturnType<typeof startComposio>>;
  before(async () => {
    chat = await startChatApp(() => {});
    composio = await startComposio();
  });
  after(async () => {
    composio.stop();
    await chat.stop();
  });

  it("looks once in half an hour, and misses nothing when Gmail could not be reached", async () => {
    const { NewMailService } = await import("./new-mail.service.ts");
    const { app } = await chat.startServer();
    const { NotificationService } = await import("../../notifications/notification.service.ts");
    const service = app.get(NewMailService, { strict: false });
    const notifications = app.get(NotificationService, { strict: false });
    const { ConnectorConnection } = chat.db.orm.public;
    const id = randomUUID();
    const start = new Date(Date.now() - 60 * MINUTE);
    const at = (minutes: number) => new Date(start.getTime() + minutes * MINUTE);
    for (const account of ["ca_x", "ca_y"]) composio.accounts.set(account, { id: account, user_id: "", status: "ACTIVE", callback: "" });
    const values = { userId: randomUUID(), connectorId: "gmail", externalAccount: "asha@gmail.com", mailCheckedAt: start };
    await ConnectorConnection.create({ id, vendorConnectionId: "ca_x", newMailAlerts: true, ...values });
    await ConnectorConnection.create({ id: randomUUID(), vendorConnectionId: "ca_y", ...values, userId: randomUUID() });
    await chat.db.orm.public.PushToken.create({ id: randomUUID(), userId: values.userId, token: "ExponentPushToken[x]", platform: "ios" });
    const checkedAt = async () => (await ConnectorConnection.first({ id }))?.mailCheckedAt?.getTime();

    await service.look(at(10));
    assert.equal(composio.requests.length, 0, "it is too early");

    composio.answer = (_request, response) => {
      response.writeHead(503).end("{}");
      return true;
    };
    await service.look(at(31));
    assert.equal(await checkedAt(), start.getTime());
    await service.look(at(32));
    assert.equal(composio.requests.length, 1, "it waits a little before it tries again");

    composio.answer = undefined;
    await Promise.all([service.look(at(40)), service.look(at(40))]);
    assert.equal(composio.requests.length, 2, "and only one looks at a time, only for who wants it");
    assert.match(String(composio.requests[1].arguments.query), new RegExp(`after:${Math.floor(start.getTime() / 1000)}$`));
    assert.equal(await checkedAt(), at(40).getTime());

    // The user turns them off while Gmail is being asked.
    composio.mails.push({ messageId: "m1", threadId: "t1", sender: "", to: "", subject: "", messageText: "", messageTimestamp: "", labelIds: [] });
    composio.answer = (_request, response) => {
      void ConnectorConnection.where({ id }).updateAndCount({ newMailAlerts: false }).then(() => {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ data: { messages: composio.mails }, successful: true, error: null, log_id: "l" }));
      });
      return true;
    };
    const ask = globalThis.fetch;
    const pushed: string[] = [];
    const push = mock.method(globalThis, "fetch", (...args: Parameters<typeof fetch>) => {
      if (!String(args[0]).startsWith("https://exp.host/")) return ask(...args);
      pushed.push(String(args[1]?.body));
      return Promise.resolve(new Response("{}"));
    });
    await service.look(at(80));
    assert.equal(composio.requests.length, 3);
    assert.deepEqual(pushed, []);

    composio.answer = undefined;
    await ConnectorConnection.where({ id }).updateAndCount({ newMailAlerts: true });
    await service.look(at(120));
    await notifications.whenDone();
    assert.equal(pushed.length, 1);
    push.mock.restore();
    await app.close();
  });
});
