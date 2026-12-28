/// <reference types="node" />

import assert from 'node:assert/strict';
import { it } from 'node:test';

import {
  checkForAppUpdate,
  isUpdateAvailable,
  parseUpdateManifest,
  parseVersionCode,
  resolveUpdateUrl,
} from '@/lib/app-update';

it('resolves the update URL from explicit config or site URL', () => {
  assert.equal(
    resolveUpdateUrl('https://cdn.example.com/version.json', 'https://example.com'),
    'https://cdn.example.com/version.json',
  );
  assert.equal(
    resolveUpdateUrl('', 'https://example.com/'),
    'https://example.com/app/version.json',
  );
  assert.equal(resolveUpdateUrl('', ''), 'https://usedolphin.app/app/version.json');
  assert.equal(
    resolveUpdateUrl('', 'http://localhost:8081'),
    'https://usedolphin.app/app/version.json',
  );
});

it('validates update manifests and rejects insecure or malformed entries', () => {
  assert.deepEqual(
    parseUpdateManifest({
      versionCode: 2,
      versionName: '1.1.0',
      apkUrl: 'https://example.com/app/dolphin-v1.1.0.apk',
      forceUpdate: true,
      notes: ' Bug fixes ',
    }),
    {
      versionCode: 2,
      versionName: '1.1.0',
      apkUrl: 'https://example.com/app/dolphin-v1.1.0.apk',
      forceUpdate: true,
      notes: 'Bug fixes',
    },
  );
  assert.equal(
    parseUpdateManifest({
      versionCode: 2,
      versionName: '1.1.0',
      apkUrl: 'http://example.com/app.apk',
    }),
    null,
  );
  assert.equal(
    parseUpdateManifest({
      versionCode: 0,
      versionName: '1.1.0',
      apkUrl: 'https://example.com/app.apk',
    }),
    null,
  );
  assert.equal(parseUpdateManifest(null), null);
});

it('parses native build version codes and compares versions', () => {
  assert.equal(parseVersionCode('3'), 3);
  assert.equal(parseVersionCode(4), 4);
  assert.equal(parseVersionCode(''), null);
  assert.equal(parseVersionCode(null), null);

  const latest = {
    versionCode: 3,
    versionName: '1.2.0',
    apkUrl: 'https://example.com/app/dolphin-v1.2.0.apk',
    forceUpdate: false,
  };
  assert.equal(isUpdateAvailable(2, latest), true);
  assert.equal(isUpdateAvailable(3, latest), false);
  assert.equal(isUpdateAvailable(4, latest), false);
});

it('reports available and up-to-date responses from checkForAppUpdate', async () => {
  const manifest = {
    versionCode: 2,
    versionName: '1.1.0',
    apkUrl: 'https://example.com/app/dolphin-v1.1.0.apk',
    forceUpdate: false,
    notes: 'Faster chat loading.',
  };

  const available = await checkForAppUpdate({
    currentVersionCode: 1,
    url: 'https://example.com/app/version.json',
    fetchImpl: async () => new Response(JSON.stringify(manifest), { status: 200 }),
  });
  assert.equal(available.status, 'available');

  const upToDate = await checkForAppUpdate({
    currentVersionCode: 2,
    url: 'https://example.com/app/version.json',
    fetchImpl: async () => new Response(JSON.stringify(manifest), { status: 200 }),
  });
  assert.equal(upToDate.status, 'up-to-date');

  const unconfigured = await checkForAppUpdate({ currentVersionCode: 1, url: '' });
  assert.equal(unconfigured.status, 'unconfigured');

  const missingVersion = await checkForAppUpdate({
    currentVersionCode: null,
    url: 'https://example.com/app/version.json',
  });
  assert.deepEqual(missingVersion, {
    status: 'error',
    message: 'Could not read the installed app version.',
  });
});
