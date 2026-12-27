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
