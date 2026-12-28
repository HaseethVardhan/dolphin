/// <reference types="node" />

import assert from 'node:assert/strict';
import { it } from 'node:test';

import { downloadInfoFromManifest, formatReleaseVersion } from '@/lib/app-download';

it('derives the display version from a GitHub release tag or versionName', () => {
  assert.equal(
    formatReleaseVersion(
      'https://github.com/HaseethVardhan/dolphin/releases/download/v4.0.0/dolphin-v4.0.0.apk',
      '4',
    ),
    'v4.0.0',
  );
  assert.equal(
    formatReleaseVersion(
      'https://github.com/HaseethVardhan/dolphin/releases/download/4.2.1/dolphin.apk',
      '4',
    ),
    'v4.2.1',
  );
  assert.equal(formatReleaseVersion('https://example.com/dolphin.apk', '4'), 'v4');
  assert.equal(formatReleaseVersion('https://example.com/dolphin.apk', 'v4.1'), 'v4.1');
});

it('builds download info from a valid version manifest and rejects invalid ones', () => {
  assert.deepEqual(
    downloadInfoFromManifest({
      versionCode: 4,
      versionName: '4',
      apkUrl:
        'https://github.com/HaseethVardhan/dolphin/releases/download/v4.0.0/dolphin-v4.0.0.apk',
      forceUpdate: true,
      notes: 'Dictation feature',
    }),
    {
      apkUrl:
        'https://github.com/HaseethVardhan/dolphin/releases/download/v4.0.0/dolphin-v4.0.0.apk',
      versionName: '4',
      versionLabel: 'v4.0.0',
    },
  );
  assert.equal(
    downloadInfoFromManifest({
      versionCode: 4,
      versionName: '4',
      apkUrl: 'http://example.com/dolphin.apk',
    }),
    null,
  );
  assert.equal(downloadInfoFromManifest(null), null);
});
