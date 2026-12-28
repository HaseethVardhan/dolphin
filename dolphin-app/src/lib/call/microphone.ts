import { MIC_CHUNK, MIC_RATE } from '@/lib/call/audio-types';

/** What comes out of it, a few hundredths of a second at a time. */
export interface Heard {
  sound: ArrayBuffer;
  /** Not one sample was anything but zero. Even a quiet room is not like that. */
  isSilent: boolean;
}

/**
 * The code that takes the sound of the microphone in browsers. It runs beside the page, so that a busy page never
 * loses a word, and brings any rate to ours. What is too high for our rate has to be filtered out before that: it
 * comes back as a lower sound otherwise, and "s", "sh" and "f" are full of it.
 *
 * Each sample is the sum of those around its place, weighed with a sinc. Its place can lie between two samples of
 * the device, so there is one filter for each place that occurs.
 */
export const MICROPHONE = `
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

registerProcessor('microphone', class extends AudioWorkletProcessor {
  constructor() {
    super();
    const shared = gcd(sampleRate, ${MIC_RATE});
    this.up = ${MIC_RATE} / shared;
    this.down = sampleRate / shared;
    const cut = Math.min(1, ${MIC_RATE} / sampleRate) * 0.94;
    const reach = Math.ceil(24 / cut);
    this.filters = Array.from({ length: this.up }, (_, place) => {
      const filter = Float32Array.from({ length: reach * 2 }, (_, tap) => {
        const at = tap - reach + 1 - place / this.up;
        const sinc = at === 0 ? 1 : Math.sin(Math.PI * cut * at) / (Math.PI * cut * at);
        const edge = Math.PI * Math.max(-1, Math.min(1, at / reach));
        return sinc * (0.42 + 0.5 * Math.cos(edge) + 0.08 * Math.cos(2 * edge));
      });
      const sum = filter.reduce((all, one) => all + one, 0);
      return filter.map((one) => one / sum);
    });
    this.kept = reach * 2;
    this.past = new Float32Array(this.kept + 128);
    this.place = 0;
    this.begin();
  }
  begin() {
    this.chunk = new Int16Array(${MIC_CHUNK});
    this.length = 0;
    this.isSilent = true;
  }
  process([[samples]]) {
    if (!samples) return true;
    const { past, kept, up } = this;
    if (past.length !== kept + samples.length) this.past = new Float32Array(kept + samples.length);
    this.past.set(past.subarray(past.length - kept));
    this.past.set(samples, kept);
    while (this.place < samples.length * up) {
      const filter = this.filters[this.place % up];
      const first = Math.floor(this.place / up) + 1;
      let sum = 0;
      for (let tap = 0; tap < filter.length; tap += 1) sum += filter[tap] * this.past[first + tap];
      if (sum !== 0) this.isSilent = false;
      this.chunk[this.length++] = Math.max(-1, Math.min(1, sum)) * 32767;
      this.place += this.down;
      if (this.length < this.chunk.length) continue;
      this.port.postMessage({ sound: this.chunk.buffer, isSilent: this.isSilent }, [this.chunk.buffer]);
      this.begin();
    }
    this.place -= samples.length * up;
    return true;
  }
});`;
