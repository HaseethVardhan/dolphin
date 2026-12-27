import {
  AudioError,
  type AudioHandlers,
  type CallAudio,
  loudness,
  toFloats,
  VOICE_RATE,
} from '@/lib/call/audio-types';
import { type Heard, MICROPHONE } from '@/lib/call/microphone';

const FADE_S = 0.05;
/** Sound comes in pieces, and the first may be alone for a moment. */
const HEAD_START_S = 0.06;

/** Call it right after a tap: browsers let a page make sound only then. */
export async function openCallAudio({ onSound, onTaken }: AudioHandlers): Promise<CallAudio> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
    throw new AudioError('missing');
  }
  // Safari on an iPhone otherwise plays Dolphin through the small speaker at the ear.
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (audioSession) audioSession.type = 'play-and-record';
  // Two, because Dolphin's voice can be stopped for a moment while the microphone goes on.
  const voice = new AudioContext({ latencyHint: 'interactive' });
  const ears = new AudioContext({ latencyHint: 'interactive' });
  void voice.resume();
  void ears.resume();
  const userMeter = ears.createAnalyser();

  let stream: MediaStream | null = null;
  let isClosed = false;
  let isHeld = false;
  const close = () => {
    if (isClosed) return;
    isClosed = true;
    document.removeEventListener('visibilitychange', wakeUp);
    for (const track of stream?.getTracks() ?? []) track.stop();
    void voice.close();
    void ears.close();
    if (audioSession) audioSession.type = 'auto';
  };
  /** A phone stops the sound of a page that was away. */
  const wakeUp = () => {
    if (document.visibilityState !== 'visible') return;
    void ears.resume();
    if (!isHeld) void voice.resume();
  };

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    const script = URL.createObjectURL(new Blob([MICROPHONE], { type: 'text/javascript' }));
    await ears.audioWorklet.addModule(script).finally(() => URL.revokeObjectURL(script));
    const microphone = new AudioWorkletNode(ears, 'microphone', { numberOfOutputs: 0 });
    microphone.port.onmessage = ({ data }: MessageEvent<Heard>) => onSound(data.sound);
    const source = ears.createMediaStreamSource(stream);
    source.connect(microphone);
    source.connect(userMeter);
    stream.getAudioTracks()[0].addEventListener('ended', () => !isClosed && onTaken());
    document.addEventListener('visibilitychange', wakeUp);
  } catch (error) {
    close();
    const { name } = error as DOMException;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new AudioError('blocked', error);
    throw new AudioError(name === 'NotFoundError' ? 'missing' : 'failed', error);
  }

  const volume = voice.createGain();
  const dolphinMeter = voice.createAnalyser();
  volume.connect(dolphinMeter).connect(voice.destination);
  let playing: AudioBufferSourceNode[] = [];
  let endsAt = 0;
  const wave = new Float32Array(1_024);
  userMeter.fftSize = dolphinMeter.fftSize = wave.length;
  const levelOf = (meter: AnalyserNode) => {
    meter.getFloatTimeDomainData(wave);
    return loudness(wave);
  };
  const setVolume = (to: number) => {
    volume.gain.cancelScheduledValues(voice.currentTime);
    volume.gain.setTargetAtTime(to, voice.currentTime, FADE_S / 3);
  };
  const goOn = () => {
    isHeld = false;
    void voice.resume();
    setVolume(1);
  };

  return {
    play: (sound) => {
      const samples = toFloats(sound);
      if (samples.length === 0 || isClosed) return;
      const buffer = voice.createBuffer(1, samples.length, VOICE_RATE);
      buffer.copyToChannel(samples, 0);
      const node = voice.createBufferSource();
      node.buffer = buffer;
      node.connect(volume);
      const startsAt = Math.max(endsAt, voice.currentTime + HEAD_START_S);
      endsAt = startsAt + buffer.duration;
      node.start(startsAt);
      playing.push(node);
      node.onended = () => {
        playing = playing.filter((other) => other !== node);
      };
    },
    hold: () => {
      isHeld = true;
      setVolume(0);
      // A cut in the middle of a word clicks, so it fades first.
      setTimeout(() => {
        if (isHeld && !isClosed) void voice.suspend();
      }, FADE_S * 1_000);
    },
    goOn,
    drop: () => {
      for (const node of playing) node.stop();
      playing = [];
      endsAt = 0;
      goOn();
    },
    levels: () => ({ user: levelOf(userMeter), dolphin: isHeld ? 0 : levelOf(dolphinMeter) }),
    close,
  };
}
