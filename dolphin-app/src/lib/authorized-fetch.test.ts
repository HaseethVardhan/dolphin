/// <reference types="node" />

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { phone } from '@/testing/native';

const KEY = 'sb-sign-in-auth-token';
const TEST = { timeout: 5_000 };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

/** A session of `userId` that lasts for `seconds` more, or ran out so long ago. */
function sessionOf(userId: string, seconds: number, token = 'token') {
  const expiresAt = Math.floor(Date.now() / 1_000) + seconds;
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return {
    access_token: `${part({ alg: 'ES256' })}.${part({ exp: expiresAt, sub: userId })}.${token}`,
    refresh_token: `refresh-${token}`,
    expires_in: seconds,
    expires_at: expiresAt,
    token_type: 'bearer',
    user: { id: userId, about: 'x'.repeat(3_000) },
  };
}

/** Never answers, and only ends when it is told to. */
const silence = (init: RequestInit) =>
  new Promise<Response>((_, reject) => {
    init.signal?.addEventListener('abort', () => reject(new TypeError('Aborted')));
  });

async function load() {
  const { authStorage, supabase } = await import('@/lib/supabase');
  const { authorizedFetch } = await import('@/lib/authorized-fetch');
  const { authorizedJson } = await import('@/lib/authorized-json');
  const { toChatError } = await import('@/lib/chat/errors');
  const kindOf = (error: unknown) => toChatError(error).kind;
  return { auth: supabase!.auth, authStorage, authorizedFetch, authorizedJson, kindOf };
}

const signal = () => new AbortController().signal;

describe('asking our server', () => {
  beforeEach(async () => {
    const { auth, authStorage } = await load();
    await auth.getSession();
    await authStorage.setItem(KEY, JSON.stringify(sessionOf('asha', 3_600)));
    phone.fetch = async () => json({ ok: true });
  });

  it('is never told that the user is signed out while a new session is saved', TEST, async () => {
    const { auth, authStorage, authorizedFetch, kindOf } = await load();
    // Supabase renews it a minute and a half before its end.
    await authStorage.setItem(KEY, JSON.stringify(sessionOf('asha', 60)));
    phone.fetch = async (url) =>
      url.includes('refresh_token') ? json(sessionOf('asha', 3_600, 'new')) : json({ ok: true });

    const asked: Promise<string>[] = [];
    void auth.getSession();
    for (let count = 0; count < 60; count += 1) {
      asked.push(authorizedFetch('asha', '/chat/work', { signal: signal() }).then(() => 'answered', kindOf));
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    assert.deepEqual(new Set(await Promise.all(asked)), new Set(['answered']));
  });

  it('refuses when someone else is signed in by now', TEST, async () => {
    const { authorizedFetch, kindOf } = await load();
    assert.equal(await authorizedFetch('ravi', '/chat/work', { signal: signal() }).then(() => '', kindOf), 'signed-out');
  });

  it('waits when the server is only asked too fast, and says so when it stays busy', TEST, async () => {
    const { authorizedJson } = await load();
    let count = 0;
    phone.fetch = async () => (++count < 2 ? json({}, 429, { 'Retry-After': '1' }) : json({ ok: true }));
    assert.deepEqual(await authorizedJson('asha', '/memory'), { ok: true });
    assert.equal(count, 2);

    phone.fetch = async () => new Response('<html><h1>502 Bad Gateway</h1></html>', { status: 502 });
    await assert.rejects(authorizedJson('asha', '/memory'), {
      message: 'Dolphin is having trouble right now. It is not your connection. Try again in a minute.',
    });
  });

  it('shows only what was written for the user', TEST, async () => {
    const { authorizedJson } = await load();
    const cases: [status: number, body: object, words: string][] = [
      [400, { message: ['name must be a string'], error: 'Bad Request', statusCode: 400 }, 'That did not work. Try again.'],
      [404, { message: 'Not Found', statusCode: 404 }, 'That did not work. Try again.'],
      [404, { message: 'Reminder not found.', error: 'Not Found', statusCode: 404 }, 'Reminder not found.'],
      [502, { reason: 'uncertain', message: 'The mail may have been sent.' }, 'The mail may have been sent.'],
      [503, { statusCode: 503, code: 'unavailable', message: 'This cannot be deleted yet.' }, 'This cannot be deleted yet.'],
      [500, { statusCode: 500, message: 'Internal server error' }, 'Dolphin is having trouble right now. It is not your connection. Try again in a minute.'],
    ];
    for (const [status, body, message] of cases) {
      phone.fetch = async () => json(body, status);
      await assert.rejects(authorizedJson('asha', '/memory'), { message });
    }
    phone.fetch = async () => new Response(null, { status: 202 });
    assert.equal(await authorizedJson('asha', '/account', { method: 'DELETE' }), null);
  });
});

describe('a session that has run out', () => {
  it('is kept when Supabase limits the address, and gone when it says no', { timeout: 40_000 }, async (t) => {
    const { auth, authStorage } = await load();
    await authStorage.setItem(KEY, JSON.stringify(sessionOf('asha', -60, 'limited')));
    // It tries again for half a minute.
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    phone.fetch = async () => {
      t.mock.timers.setTime(Date.now() + 31_000);
      return json({ code: 'over_request_rate_limit', message: 'Too many' }, 429);
    };
    const { data } = await auth.getSession();
    assert.equal(data.session, null);
    assert.ok(await authStorage.getItem(KEY));

    await authStorage.setItem(KEY, JSON.stringify(sessionOf('asha', -60, 'revoked')));
    phone.fetch = async () => json({ code: 'refresh_token_not_found', message: 'Gone' }, 400);
    await auth.getSession();
    assert.equal(await authStorage.getItem(KEY), null);
  });

  it('is forgotten on an iPhone when the app was deleted, and not when it was updated', TEST, async () => {
    const { createAuthStorage } = await import('@/lib/auth-storage');
    phone.os = 'ios';
    phone.files.clear();
    phone.safe.clear();

    phone.safe.set(KEY, 'from a version before');
    const first = createAuthStorage(KEY);
    assert.equal(await first.getItem(KEY), 'from a version before');
    await first.setItem(KEY, 'new');
    assert.equal(await createAuthStorage(KEY).getItem(KEY), 'new');

    phone.files.clear();
    assert.equal(await createAuthStorage(KEY).getItem(KEY), null);
  });
});

// Last, because the renewal that gets no answer goes on trying.
describe('a renewal that gets no answer', () => {
  it('ends with its signal, also while the session is renewed', TEST, async () => {
    const { authStorage, authorizedFetch, kindOf } = await load();
    await authStorage.setItem(KEY, JSON.stringify(sessionOf('asha', -60, 'silent')));
    phone.fetch = (_url, init) => silence(init);

    const controller = new AbortController();
    const asked = authorizedFetch('asha', '/chat/work', { signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    assert.equal(await asked.then(() => 'answered', kindOf), 'unreachable');
  });
});
