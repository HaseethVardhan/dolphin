/// <reference types="node" />

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { phone } from '@/testing/native';

const SITE = 'https://dolphin.example/auth/callback';

const sessionOf = (email: string) => ({
  access_token: 'token',
  refresh_token: 'refresh',
  expires_in: 3_600,
  token_type: 'bearer',
  user: { id: 'asha', email },
});

async function load() {
  const redirect = await import('@/lib/auth-redirect');
  const { supabase } = await import('@/lib/supabase');
  return { ...redirect, auth: supabase!.auth };
}

describe('a link in a mail', () => {
  let asked: { url: string; body: Record<string, unknown> }[] = [];

  beforeEach(() => {
    asked = [];
    phone.files.clear();
    phone.fetch = async (url, init) => {
      asked.push({ url, body: JSON.parse(String(init.body ?? '{}')) });
      return url.includes('/logout') ? new Response(null, { status: 204 }) : Response.json(sessionOf('asha@example.com'));
    };
  });

  it('signs in from any browser, and only when it is pressed', async () => {
    const { mailLinkIn, openMailLink, auth } = await load();
    const events: string[] = [];
    const { data } = auth.onAuthStateChange((event) => void events.push(event));
    for (const [type, event] of [['email', 'SIGNED_IN'], ['recovery', 'PASSWORD_RECOVERY']]) {
      const link = mailLinkIn(`${SITE}?token_hash=abc&type=${type}&email=Asha%40example.com`);
      assert.ok(link);
      assert.equal(asked.length, 0);
      assert.deepEqual(await openMailLink(link), { error: null });
      const [{ url, body }] = asked.splice(0);
      assert.match(url, /\/verify$/);
      assert.deepEqual([body.token_hash, body.type], ['abc', type]);
      assert.ok(events.includes(event), event);
    }
    data.subscription.unsubscribe();
  });

  it('does not sign in to an account that it did not name', async () => {
    const { mailLinkIn, openMailLink, auth } = await load();
    const link = mailLinkIn(`${SITE}?token_hash=abc&type=email&email=ravi%40example.com`);
    assert.ok(link);
    const { error } = await openMailLink(link);
    assert.equal(error?.title, 'This link is not valid');
    assert.equal((await auth.getSession()).data.session, null);
  });

  it('from before goes on working, and says what to do when another browser asked for it', async () => {
    const { completeAuthRedirect, mailLinkIn } = await load();
    const url = `${SITE}?code=123&sb_flow_id=flow-12345678`;
    assert.equal(mailLinkIn(url), null);
    const { error, notice } = await completeAuthRedirect(url);
    assert.equal(error, null);
    assert.equal(notice?.title, 'Now sign in');
    assert.equal(asked.length, 0);
  });
});
