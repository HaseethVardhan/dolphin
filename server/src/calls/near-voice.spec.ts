import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { NearVoice } from "./near-voice.ts";

type Floor = Parameters<NearVoice["pass"]>[1];

const RATE = 16_000;
/** What the app sends at once. */
const BLOCK_BYTES = 1_280;

/** A sound of this loudness, in dB below the loudest that there is. */
function sound(db: number, seconds: number): Buffer {
  const samples = new Int16Array(Math.round(seconds * RATE));
  const height = 32_768 * 10 ** (db / 20) * Math.SQRT2;
  for (let at = 0; at < samples.length; at += 1) samples[at] = Math.round(height * Math.sin((2 * Math.PI * 200 * at) / RATE));
  return Buffer.from(samples.buffer);
}

/** How much of a sound came through, from 0 to 1. */
function heard(near: NearVoice, input: Buffer, floor: Floor = "listening"): number {
  let left = 0;
  for (let at = 0; at < input.length; at += BLOCK_BYTES) {
    const passed = near.pass(input.subarray(at, at + BLOCK_BYTES), floor);
    for (let sample = 0; sample < passed.length; sample += 2) if (passed.readInt16LE(sample) !== 0) left += 2;
  }
  return Math.round((left / input.length) * 100) / 100;
}

const USER = -23;
const TELEVISION = -37;
const HUSH = -70;

/** A call next to a television, in which the user has said something. */
function nextToTelevision(): NearVoice {
  const near = new NearVoice();
  heard(near, sound(TELEVISION, 1.5), "speaking");
  heard(near, sound(USER, 2));
  heard(near, sound(TELEVISION, 1));
  near.endOfWords(true);
  return near;
}

describe("NearVoice", () => {
  it("lets everything pass until it knows the user", () => {
    const near = new NearVoice();
    assert.ok(heard(near, sound(TELEVISION, 3)) > 0.95);
  });

  it("does not take the hello of Dolphin for somebody, but keeps what somebody says at the same time", () => {
    const alone = new NearVoice();
    assert.equal(heard(alone, sound(USER, 2), "speaking"), 0);
    // The last word comes back a little later.
    assert.equal(heard(alone, sound(USER, 0.2)), 0);
    assert.ok(heard(alone, sound(HUSH, 0.5)) < 0.5);
    assert.ok(heard(alone, sound(USER, 1)) > 0.95);

    const together = new NearVoice();
    heard(together, sound(HUSH, 1), "speaking");
    assert.equal(heard(together, sound(USER, 1), "speaking"), 0);
    // All of the two seconds, and what they go on with.
    assert.ok(heard(together, sound(USER, 1)) >= 2.9);
  });

  it("finds the end of what the user says next to a television, also the first time", () => {
    const near = new NearVoice();
    heard(near, sound(TELEVISION, 1.5), "speaking");
    assert.ok(heard(near, sound(USER, 2)) > 0.95);
    // The end of the last word goes along, and then it is quiet.
    const after = heard(near, sound(TELEVISION, 2));
    assert.ok(after > 0.15 && after < 0.25, `${after}`);
  });

  it("hears the user again at once, with the soft beginning of their first word", () => {
    const near = nextToTelevision();
    assert.equal(heard(near, sound(TELEVISION, 2)), 0);
    const passed = heard(near, sound(USER - 3, 1));
    assert.ok(passed >= 1.15, `${passed}`);
  });

  it("does not let a television interrupt Dolphin, but the user", () => {
    const near = nextToTelevision();
    heard(near, sound(TELEVISION, 1), "speaking");
    assert.equal(heard(near, sound(TELEVISION, 3), "speaking"), 0);
    assert.ok(heard(near, sound(USER, 1), "speaking") > 0.95);
  });

  it("changes nothing in a quiet room, however softly the user speaks", () => {
    const near = new NearVoice();
    heard(near, sound(HUSH, 1.5), "speaking");
    for (const db of [USER, USER - 10, USER - 20, USER]) {
      assert.ok(heard(near, sound(db, 1)) > 0.95, `${db}`);
      assert.ok(heard(near, sound(HUSH, 1)) > 0.95);
      near.endOfWords(true);
      assert.ok(heard(near, sound(HUSH, 1), "speaking") > 0.95);
    }
  });

  it("notices somebody who begins to talk after the user, but lets the user speak more softly for a while", () => {
    const near = new NearVoice();
    heard(near, sound(HUSH, 1.5), "speaking");
    heard(near, sound(USER, 2));
    assert.ok(heard(near, sound(USER - 13, 1.8)) > 0.95);
    heard(near, sound(USER - 13, 1.2));
    assert.equal(heard(near, sound(USER - 13, 2)), 0);
    assert.ok(heard(near, sound(USER, 1)) > 0.95);
  });

  it("is not made deaf by the voice of Dolphin from the loudspeaker, nor by a horn", () => {
    const near = nextToTelevision();
    heard(near, sound(USER + 10, 4), "speaking");
    assert.ok(heard(near, sound(USER, 1)) > 0.95);
    near.endOfWords(true);
    heard(near, sound(USER + 15, 0.5));
    near.endOfWords(false);
    assert.ok(heard(near, sound(USER - 4, 1)) > 0.95);
  });

  it("leaves out Dolphin from the loudspeaker, from its first word on, and still hears the user", () => {
    const near = new NearVoice();
    const echo = USER - 14;
    for (let time = 0; time < 2; time += 1) {
      heard(near, sound(echo, 2), "speaking");
      heard(near, sound(HUSH, 0.5));
      heard(near, sound(USER, 1));
      heard(near, sound(HUSH, 0.8));
      near.endOfWords(true);
      heard(near, sound(HUSH, 1), "thinking");
    }
    assert.equal(heard(near, sound(echo, 2), "speaking"), 0);
    assert.ok(heard(near, sound(USER, 1), "speaking") > 0.95);
    // It is quiet again as soon as Dolphin is, so the user may speak as softly as they like.
    heard(near, sound(HUSH, 0.5));
    assert.ok(heard(near, sound(echo, 1)) > 0.95);
  });

  it("gets used to a user who has moved away", () => {
    const near = nextToTelevision();
    for (let time = 0; time < 3; time += 1) {
      heard(near, sound(USER - 5, 1));
      near.endOfWords(true);
    }
    assert.ok(heard(near, sound(USER - 9, 1)) > 0.95);
  });

  it("gives back as much as it gets, in whole samples, whatever the size of the pieces", () => {
    const near = new NearVoice();
    const input = sound(USER, 1);
    let bytes = 0;
    for (let at = 0; at < input.length; at += 998) {
      const passed = near.pass(input.subarray(at, at + 998), "listening");
      assert.equal(passed.length % 2, 0);
      bytes += passed.length;
    }
    assert.ok(input.length - bytes < 640, `${bytes} of ${input.length}`);
  });
});
