import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import type { AppStateStatus } from 'react-native';

import { endOutOfSight } from '@/lib/dictation/in-sight';
import type { DictationPhase, DictationState } from '@/lib/dictation/session';

function setUp() {
  let phase: DictationPhase | null = 'starting';
  let finished = 0;
  const listeners = new Set<() => void>();
  const watchers = new Set<(state: AppStateStatus) => void>();
  const sight = {
    currentState: 'active' as AppStateStatus,
    addEventListener: (_type: 'change', watcher: (state: AppStateStatus) => void) => {
      watchers.add(watcher);
      return { remove: () => watchers.delete(watcher) };
    },
  };
  const stop = endOutOfSight(sight, {
    getState: () => (phase ? ({ phase } as DictationState) : null),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    finish: () => (finished += 1),
  });
  return {
    stop,
    finished: () => finished,
    left: () => listeners.size + watchers.size,
    go: (state: AppStateStatus) => {
      sight.currentState = state;
      for (const watcher of watchers) watcher(state);
    },
    become: (next: DictationPhase | null) => {
      phase = next;
      for (const listener of listeners) listener();
    },
  };
}

describe('endOutOfSight', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('goes on after Android has asked for the microphone', () => {
    const app = setUp();
    app.go('background');
    app.become('listening');
    mock.timers.tick(300);
    app.go('active');
    mock.timers.tick(5_000);
    assert.equal(app.finished(), 0);
    // And from then on it counts.
    app.go('background');
    assert.equal(app.finished(), 1);
  });

  it('ends it for somebody who does not come back from that', () => {
    const app = setUp();
    app.go('background');
    app.become('listening');
    mock.timers.tick(1_500);
    assert.equal(app.finished(), 1);
  });

  it('does nothing about what is over', () => {
    const app = setUp();
    app.go('background');
    app.become('listening');
    app.become(null);
    mock.timers.tick(5_000);
    app.become('listening');
    app.stop();
    mock.timers.tick(5_000);
    assert.deepEqual([app.finished(), app.left()], [0, 0]);
  });
});
