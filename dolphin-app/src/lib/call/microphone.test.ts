import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';

import { MIC_CHUNK, MIC_RATE } from '@/lib/call/audio-types';
import { type Heard, MICROPHONE } from '@/lib/call/microphone';

interface Processor {
  process: (inputs: Float32Array[][]) => boolean;
}

/** Gives a sound to the code as a browser does, and gives back what the server would get. */
function hear(samples: Float32Array, rate: number, block = 128) {
  const heard: Heard[] = [];
  let Microphone: (new () => Processor) | undefined;
  class AudioWorkletProcessor {
    port = { postMessage: (message: Heard) => heard.push(message) };
  }
  runInNewContext(MICROPHONE, {
    sampleRate: rate,
    AudioWorkletProcessor,
    registerProcessor: (_name: string, processor: new () => Processor) => (Microphone = processor),
  });
  const microphone = new Microphone!();
  for (let at = 0; at + block <= samples.length; at += block) {
    microphone.process([[samples.subarray(at, at + block)]]);
  }
  return { heard, samples: heard.flatMap(({ sound }) => [...new Int16Array(sound)]) };
}

const tone = (pitch: number, rate: number, { seconds = 1, level = 0.5 } = {}) =>
  Float32Array.from({ length: rate * seconds }, (_, at) => level * Math.sin((2 * Math.PI * pitch * at) / rate));

/** How much louder or quieter a tone came out, in decibels, and how loud everything else is beside it. */
function measure(samples: number[], pitch: number) {
  const settled = samples.slice(1_600, 14_400);
  const angle = (at: number) => (2 * Math.PI * pitch * at) / MIC_RATE;
  let [cosine, sine] = [0, 0];
  settled.forEach((sample, at) => {
    cosine += (2 * sample * Math.cos(angle(at))) / settled.length;
    sine += (2 * sample * Math.sin(angle(at))) / settled.length;
  });
  const rest = settled.map((sample, at) => sample - cosine * Math.cos(angle(at)) - sine * Math.sin(angle(at)));
  const full = 0.5 * 32_767;
  return {
    tone: 20 * Math.log10(Math.hypot(cosine, sine) / full + 1e-9),
    rest: 20 * Math.log10(Math.sqrt((2 * rest.reduce((sum, one) => sum + one * one, 0)) / rest.length) / full + 1e-9),
  };
}

describe('MICROPHONE', () => {
  for (const rate of [48_000, 44_100, 24_000]) {
    it(`keeps a voice as it is at ${rate} Hz, and lets nothing higher fold into it`, () => {
      for (const pitch of [200, 1_000, 3_000, 5_000, 7_000]) {
        const { tone: loss, rest } = measure(hear(tone(pitch, rate), rate).samples, pitch);
        assert.ok(Math.abs(loss) < 0.5, `${pitch} Hz changed by ${loss.toFixed(1)} dB`);
        assert.ok(rest < -70, `${pitch} Hz has noise at ${rest.toFixed(0)} dB`);
      }
      for (const pitch of [9_000, 10_000, 11_500, 15_000].filter((high) => high < rate / 2)) {
        const { tone: loss } = measure(hear(tone(pitch, rate), rate).samples, MIC_RATE - pitch);
        assert.ok(loss < -60, `${pitch} Hz comes back at ${loss.toFixed(0)} dB`);
      }
    });
  }

  it('is neither faster nor slower than the voice, also when the device has a lower rate than ours', () => {
    for (const rate of [96_000, 48_000, 44_100, 16_000, 8_000]) {
      const { samples } = hear(tone(440, rate, { seconds: 4 }), rate);
      assert.ok(4 * MIC_RATE - samples.length <= MIC_CHUNK, `${rate} Hz gives ${samples.length} samples`);
      assert.ok(Math.abs(measure(samples, 440).tone) < 0.5);
    }
  });

  it('sends pieces of one size, whatever the size of the blocks', () => {
    const small = hear(tone(440, 44_100), 44_100);
    const large = hear(tone(440, 44_100), 44_100, 256);
    assert.ok(small.heard.every(({ sound }) => sound.byteLength === MIC_CHUNK * 2));
    assert.deepEqual(large.samples.slice(0, 14_000), small.samples.slice(0, 14_000));
  });

  it('never goes past the loudest', () => {
    const { samples } = hear(tone(200, 48_000, { level: 1.5 }), 48_000);
    assert.deepEqual([Math.min(...samples), Math.max(...samples)], [-32_767, 32_767]);
  });

  it('tells a microphone that gives nothing from a quiet room', () => {
    assert.ok(hear(new Float32Array(48_000), 48_000).heard.every(({ isSilent }) => isSilent));
    const room = Float32Array.from({ length: 48_000 }, () => (Math.random() - 0.5) * 1e-5);
    assert.ok(hear(room, 48_000).heard.every(({ isSilent }) => !isSilent));
  });
});
