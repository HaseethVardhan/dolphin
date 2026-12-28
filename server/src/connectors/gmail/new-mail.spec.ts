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

  /** A noon in India, some days from now, so that nothing else is due. */
  const NOON = Date.parse(`${new Date(Date.now() + 5 * 24 * 60 * MINUTE).toISOString().slice(0, 10)}T06:30:00Z`);
  const at = (minutes: number) => new Date(NOON + minutes * MINUTE);

  async function start() {
    const { NewMailService } = await import("./new-mail.service.ts");
    const { NotificationService } = await import("../../notifications/notification.service.ts");
    const { app } = await chat.startServer();
    const pushed: string[] = [];
    const ask = globalThis.fetch;
    const push = mock.method(globalThis, "fetch", (...args: Parameters<typeof fetch>) => {
      if (!String(args[0]).startsWith("https://exp.host/")) return ask(...args);
      pushed.push(String(args[1]?.body));
      return Promise.resolve(new Response("{}"));
    });
    composio.answer = undefined;
    composio.requests.length = 0;
    return {
      service: app.get(NewMailService, { strict: false }),
      notifications: app.get(NotificationService, { strict: false }),
      pushed,
      stop: async () => {
        push.mock.restore();
        await chat.db.orm.public.ConnectorConnection.where({ connectorId: "gmail" }).deleteAndCount();
        await app.close();
      },
    };
  }

  async function connectMail({ newMailAlerts = true, triedAt = at(0) } = {}) {
    const [id, userId, account] = [randomUUID(), randomUUID(), `ca_${randomUUID()}`];
    composio.accounts.set(account, { id: account, user_id: userId, status: "ACTIVE", callback: "" });
    await chat.db.orm.public.ConnectorConnection.create({ id, userId, connectorId: "gmail", externalAccount: "asha@gmail.com", vendorConnectionId: account, newMailAlerts, mailCheckedAt: at(0), mailTriedAt: triedAt });
    await chat.db.orm.public.PushToken.create({ id: randomUUID(), userId, token: `ExponentPushToken[${id}]`, platform: "ios" });
    return { id, userId, account };
  }
  const rowOf = (id: string) => chat.db.orm.public.ConnectorConnection.first({ id });
  const mail = { messageId: "m1", threadId: "t1", sender: "", to: "", subject: "", messageText: "", messageTimestamp: "", labelIds: [] };

  it("looks once in an hour, and misses nothing when Gmail could not be reached", async () => {
    const { service, notifications, pushed, stop } = await start();
    const { id, userId } = await connectMail();
    await connectMail({ newMailAlerts: false });

    await service.look(at(59));
    assert.equal(composio.requests.length, 0, "it is too early");

    composio.answer = (_request, response) => {
      response.writeHead(503).end("{}");
      return true;
    };
    await service.look(at(61));
    assert.equal((await rowOf(id))?.mailCheckedAt?.getTime(), at(0).getTime());
    await service.look(at(100));
    assert.equal(composio.requests.length, 1, "it waits before it tries again");

    composio.answer = undefined;
    await Promise.all([service.look(at(122)), service.look(at(122))]);
    assert.equal(composio.requests.length, 2, "and only one looks at a time, only for who wants it");
    assert.match(String(composio.requests[1]?.arguments.query), new RegExp(`after:${Math.floor(NOON / 1000)}$`));
    assert.equal((await rowOf(id))?.mailCheckedAt?.getTime(), at(122).getTime());

    // The user turns them off while Gmail is being asked.
    composio.mails.push(mail);
    composio.answer = (_request, response) => {
      void chat.db.orm.public.ConnectorConnection.where({ id }).updateAndCount({ newMailAlerts: false }).then(() => {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ data: { messages: composio.mails }, successful: true, error: null, log_id: "l" }));
      });
      return true;
    };
    await service.look(at(190));
    assert.equal(composio.requests.length, 3);
    assert.deepEqual(pushed, []);

    composio.answer = undefined;
    await chat.db.orm.public.ConnectorConnection.where({ id }).updateAndCount({ newMailAlerts: true });
    await service.look(at(260));
    await notifications.whenDone();
    assert.equal(pushed.length, 1);
    assert.equal((await chat.db.orm.public.Usage.where({ userId }).all()).length, 0, "it is not taken from the day of the user");
    composio.mails.length = 0;
    await stop();
  });

  it("asks nothing at night on the clock of the user, and tells it in the morning", async () => {
    const { service, notifications, pushed, stop } = await start();
    const { userId } = await connectMail();
    composio.mails.push(mail);
    await service.look(at(11.5 * 60));
    assert.equal(composio.requests.length, 0, "half past eleven in India");
    await service.look(at(19.5 * 60));
    await notifications.whenDone();
    assert.equal(composio.requests.length, 1, "half past seven");
    assert.equal(pushed.length, 1);
    // The same moment is an evening in New York.
    await chat.db.orm.public.UserProfile.create({ id: userId, timezone: "America/New_York" });
    await service.look(at(24 * 60 + 11.5 * 60));
    assert.equal(composio.requests.length, 2);
    composio.mails.length = 0;
    await stop();
  });

  it("gives everybody their turn, also when some always fail", async () => {
    const { service, stop } = await start();
    const failing = new Set<string>();
    for (let count = 0; count < 20; count += 1) failing.add((await connectMail()).account);
    const { account } = await connectMail({ triedAt: at(1) });
    composio.answer = ({ connected_account_id }, response) => {
      if (!failing.has(connected_account_id)) return false;
      response.writeHead(503).end("{}");
      return true;
    };
    await service.look(at(70));
    await service.look(at(71));
    assert.ok(composio.requests.some(({ connected_account_id }) => connected_account_id === account));
    await stop();
  });
});
