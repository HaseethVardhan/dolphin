/// <reference types="node" />

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { keptInParts } from './kept-in-parts';

const KEY = 'session';
const LONG = `{"name":"${'आशीष 🐬 '.repeat(700)}"}`;
const OTHER = `{"name":"${'x'.repeat(5_000)}"}`;

/** A store that takes its time, as the one of a phone does. `writesLeft` is how many changes it makes before the app is closed. */
function createStore(disk = new Map<string, string>()) {
  const store = { disk, writesLeft: Infinity };
  const later = <T>(work: () => T) => new Promise<T>((resolve) => setTimeout(() => resolve(work()), 1));
  const change = (work: () => void) =>
    store.writesLeft-- > 0 ? later(work) : new Promise<void>(() => {});
  return Object.assign(store, {
    getItemAsync: (key: string) => later(() => disk.get(key) ?? null),
    setItemAsync: (key: string, value: string) => change(() => void disk.set(key, value)),
    deleteItemAsync: (key: string) => change(() => void disk.delete(key)),
  });
}

describe('keptInParts', () => {
  it('gives back what it was given, and leaves nothing behind', async () => {
    const store = createStore();
    const kept = keptInParts(store);
    for (const text of [LONG, 'short', OTHER, '']) {
      await kept.setItem(KEY, text);
      assert.equal(await kept.getItem(KEY), text);
    }
    await kept.setItem(KEY, LONG);
    for (const part of store.disk.values()) assert.ok(Buffer.byteLength(part) <= 2_048);
    assert.equal([...store.disk.values()].some((part) => part.includes('\ufffd')), false);

    await kept.removeItem(KEY);
    assert.equal(await kept.getItem(KEY), null);
    assert.equal(store.disk.size, 0);
  });

  it('never says that there is nothing while something new is written', async () => {
    const kept = keptInParts(createStore());
    await kept.setItem(KEY, LONG);
    const writing = kept.setItem(KEY, OTHER);
    const seen = await Promise.all(Array.from({ length: 20 }, () => kept.getItem(KEY)));
    await writing;
    assert.deepEqual(new Set(seen), new Set([OTHER]));
  });

  it('has the old or the new one when the app is closed in the middle', async () => {
    for (let writes = 0; writes < 30; writes += 1) {
      const store = createStore();
      const kept = keptInParts(store);
      await kept.setItem(KEY, LONG);
      store.writesLeft = writes;
      await Promise.race([kept.setItem(KEY, OTHER), new Promise((resolve) => setTimeout(resolve, 40))]);

      const found = await keptInParts(createStore(store.disk)).getItem(KEY);
      assert.ok(found === LONG || found === OTHER, `after ${writes} changes`);
    }
  });

  it('reads what versions before it have kept, and puts it in its own place', async () => {
    const former = [
      new Map([[KEY, 'short']]),
      new Map([[`${KEY}.__chunks`, '2'], [`${KEY}.__0`, 'sho'], [`${KEY}.__1`, 'rt']]),
    ];
    for (const disk of former) {
      const kept = keptInParts(createStore(disk));
      assert.equal(await kept.getItem(KEY), 'short');
      assert.equal(await kept.isNew(KEY), false);
      await kept.setItem(KEY, OTHER);
      assert.equal(await kept.getItem(KEY), OTHER);
      assert.equal(await kept.isNew(KEY), true);
      assert.equal([...disk.keys()].some((name) => name === KEY || name.includes('__')), false);
    }
  });

  it('goes on after the store has refused something', async () => {
    const store = createStore();
    const kept = keptInParts(store);
    await kept.setItem(KEY, 'one');
    const { setItemAsync } = store;
    store.setItemAsync = () => Promise.reject(new Error('Locked'));
    await assert.rejects(kept.setItem(KEY, 'two'));
    store.setItemAsync = setItemAsync;
    assert.equal(await kept.getItem(KEY), 'one');
  });
});
