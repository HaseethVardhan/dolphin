import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { AttachmentApi } from '@/lib/attachments/api';
import { Pictures } from '@/lib/attachments/pictures.web';

it('asks the server for a picture whose own address does not work any more', async () => {
  let downloads = 0;
  const download = async () => {
    downloads += 1;
    return new Blob(['picture']);
  };
  const pictures = new Pictures({ download } as unknown as AttachmentApi, 'user');
  pictures.keep('one', 'blob:gone');
  assert.deepEqual(await pictures.load('one'), { uri: 'blob:gone' });
  assert.equal(downloads, 0);

  pictures.drop('one');
  assert.equal(pictures.known('one'), undefined);
  assert.notDeepEqual(await pictures.load('one'), { uri: 'blob:gone' });
  assert.equal(downloads, 1);
});

it('makes room in a page that stays open for long, but never takes what is on the screen', async () => {
  const pictures = new Pictures({ download: async () => new Blob(['x']) } as unknown as AttachmentApi, 'user');
  const leave: (() => void)[] = [];
  for (let count = 0; count < 100; count += 1) {
    await pictures.load(`p${count}`);
    leave.push(pictures.show(`p${count}`));
  }
  assert.ok(pictures.known('p0'));
  // Everything but the first one and the newest scrolls out of the chat.
  for (const go of leave.slice(1, 95)) go();
  const known = Array.from({ length: 100 }, (_, count) => `p${count}`).filter((id) => pictures.known(id));
  assert.equal(known.length, 60);
  assert.ok(known.includes('p0') && known.includes('p99'));
});
