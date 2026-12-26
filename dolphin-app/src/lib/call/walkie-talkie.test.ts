import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { createWalkieTalkie } from '@/lib/call/walkie-talkie';

function setUp() {
  const log: string[] = [];
  let finish = () => {};
  const audio = createWalkieTalkie(
    {
      listen: async () => void log.push('listen'),
      speak: (sound) => {
        log.push(`speak ${sound.length}`);
        return new Promise((resolve) => (finish = resolve));
      },
      hush: () => {
        log.push('hush');
        finish();
      },
      close: () => log.push('close'),
    },
    { getUserLevel: () => 0.4, onProblem: (error) => assert.fail(String(error)) },
  );
  return { audio, log, finish: () => finish() };
}

const settle = async () => {
  for (let turns = 0; turns < 10; turns += 1) await Promise.resolve();
};
async function pass(ms: number) {
  await settle();
  mock.timers.tick(ms);
  await settle();
}

describe('createWalkieTalkie', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));
  afterEach(() => mock.timers.reset());

  it('puts the pieces of a sentence together, and listens again after the last one', async () => {
    const { audio, log, finish } = setUp();
    audio.play(new ArrayBuffer(100));
    await pass(50);
    audio.play(new ArrayBuffer(60));
    await pass(140);
    assert.deepEqual(log, ['speak 160']);
    assert.equal(audio.levels().user, 0);

    audio.play(new ArrayBuffer(20));
    finish();
    await pass(0);
    finish();
    await pass(220);
    assert.deepEqual(log, ['speak 160', 'speak 20', 'listen']);
    assert.equal(audio.levels().user, 0.4);
  });

  it('listens at once when the user cuts in', async () => {
    const { audio, log } = setUp();
    audio.play(new ArrayBuffer(100));
    await pass(140);
    audio.play(new ArrayBuffer(100));
    audio.drop();
    await pass(220);
    assert.deepEqual(log, ['speak 100', 'hush', 'listen']);
  });

  it('says nothing more once it is closed', async () => {
    const { audio, log } = setUp();
    audio.play(new ArrayBuffer(100));
    audio.close();
    audio.play(new ArrayBuffer(100));
    await pass(1_000);
    assert.deepEqual(log, ['close']);
  });
});
