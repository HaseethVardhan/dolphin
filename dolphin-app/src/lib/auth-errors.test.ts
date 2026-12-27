import assert from 'node:assert/strict';
import { it } from 'node:test';

import { redirectErrorMessage } from '@/lib/auth-errors';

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

it('never shows what somebody has written into a link', () => {
  const { title, advice } = redirectErrorMessage({
    error: 'Call 1800 000 000',
    error_code: 'Your account is locked',
    error_description: 'Your account is locked. Call 1800 000 000',
  });
  assert.doesNotMatch(`${title} ${advice}`, /locked|1800/);
});
