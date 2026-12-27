import assert from 'node:assert/strict';
import { it } from 'node:test';

import { attempt, redirectErrorMessage } from '@/lib/auth-errors';

it('says that a link is used up, whatever else came with it', () => {
  const { title, advice } = redirectErrorMessage({
    error: 'access_denied',
    error_code: 'otp_expired',
    error_description: 'Email link is invalid or has expired',
  });
  assert.equal(title, 'It is too old, or was used before');
  assert.match(advice ?? '', /new one/);
});

it('does not send someone who said no to Google after a new link', () => {
  const { advice } = redirectErrorMessage({
    error: 'access_denied',
    error_description: 'The user denied access',
  });
  assert.doesNotMatch(advice ?? '', /link/);
});

it('passes on a reason it does not know', () => {
  assert.equal(
    redirectErrorMessage({ error: 'access_denied', error_code: 'signup_disabled', error_description: 'Signups not allowed' }).title,
    'Signups not allowed',
  );
});

it('says in plain words that the browser blocked the window', async () => {
  const blocked = Object.assign(new Error('Popup window was blocked'), { code: 'ERR_WEB_BROWSER_BLOCKED' });
  const { error } = await attempt(() => Promise.reject(blocked));
  assert.equal(error?.title, 'Your browser blocked the Google window');
});
