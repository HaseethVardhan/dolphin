import {
  AudioError,
  type AudioHandlers,
  type CallAudio,
  loudness,
  toFloats,
  VOICE_RATE,
} from '@/lib/call/audio-types';
import { watchForSound } from '@/lib/call/deaf';
import { hearsItself } from '@/lib/call/echo';
import { type Heard, MICROPHONE } from '@/lib/call/microphone';

const FADE_S = 0.05;
/** Sound comes in pieces, and the first may be alone for a moment. */
const HEAD_START_S = 0.06;
/** How long Dolphin's voice is still in the room after its last sound. */
const ECHO_S = 0.3;
/** A microphone that ends sooner than this ends again at once. */
const SHORTEST_MS = 2_000;
/** With people and a television nearby, Dolphin hears better with the noise suppression of the browser. */
const WISHES = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
/** Browsers inside other apps, which do not let a page listen. */
const IN_ANOTHER_APP = /Instagram|FBAN|FBAV|FB_IAB/;

/** Call it right after a tap: browsers let a page make sound only then. */
export async function openCallAudio({ onSound, onTaken, onDeaf }: AudioHandlers): Promise<CallAudio> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
    throw new AudioError('unsupported');
  }
  // Safari on an iPhone otherwise plays Dolphin through the small speaker at the ear.
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (audioSession) audioSession.type = 'play-and-record';
  // Two, because Dolphin's voice can be stopped for a moment while the microphone goes on.
  const voice = new AudioContext({ latencyHint: 'interactive' });
  const ears = new AudioContext({ latencyHint: 'interactive' });
  const userMeter = ears.createAnalyser();
  let watch: ReturnType<typeof watchForSound> | null = null;
  let stream: MediaStream | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let microphone: AudioWorkletNode | null = null;
  let takesTurns = false;
  let isClosed = false;
  let isHeld = false;
  let endsAt = 0;
  /** The same with the chimes. */
  let soundsUntil = 0;

  // While a phone call goes on, the browser says no.
  const wake = (context: AudioContext) => void context.resume().catch(() => {});
  /** A phone stops the sound of a page that was away, and of every page while the phone rings. */
  const wakeUp = () => {
    if (isClosed || document.visibilityState !== 'visible') return;
    wake(ears);
    if (!isHeld) wake(voice);
  };
  const letGo = () => {
    source?.disconnect();
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = source = null;
  };
  const close = () => {
    if (isClosed) return;
    isClosed = true;
    watch?.stop();
    document.removeEventListener('visibilitychange', wakeUp);
    letGo();
    void voice.close();
    void ears.close();
    if (audioSession) audioSession.type = 'auto';
  };

  const open = async () => {
    letGo();
    const opened = await navigator.mediaDevices.getUserMedia({ audio: WISHES });
    stream = opened;
    if (isClosed) letGo();
  };
  const connect = () => {
    if (!stream || !microphone) return;
    const opened = stream;
    const openedAt = Date.now();
    const [track] = opened.getAudioTracks();
    track.addEventListener('ended', () => {
      if (isClosed || stream !== opened) return;
      // A headset was unplugged, and most devices have another microphone.
      if (Date.now() - openedAt < SHORTEST_MS) onTaken();
      else listen().catch(onTaken);
    });
    takesTurns = hearsItself(track, navigator.userAgent);
    source = ears.createMediaStreamSource(opened);
    source.connect(microphone);
    source.connect(userMeter);
    // Not before: the user may take a while to allow it.
    watch ??= watchForSound(onDeaf);
    wakeUp();
  };
  const listen = () => open().then(connect);

  try {
    wakeUp();
    await open();
    const script = URL.createObjectURL(new Blob([MICROPHONE], { type: 'text/javascript' }));
    await ears.audioWorklet.addModule(script).finally(() => URL.revokeObjectURL(script));
    microphone = new AudioWorkletNode(ears, 'microphone', { numberOfOutputs: 0 });
    microphone.port.onmessage = ({ data: { sound, isSilent } }: MessageEvent<Heard>) => {
      watch?.hear(isSilent);
      if (takesTurns && !isHeld && voice.currentTime < soundsUntil + ECHO_S) return;
      onSound(sound);
    };
    connect();
    document.addEventListener('visibilitychange', wakeUp);
    for (const context of [ears, voice]) context.addEventListener('statechange', wakeUp);
  } catch (error) {
    close();
    throw problemWith(error);
  }

  const volume = voice.createGain();
  const dolphinMeter = voice.createAnalyser();
  volume.connect(dolphinMeter).connect(voice.destination);
  let playing: AudioBufferSourceNode[] = [];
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
    wake(voice);
    setVolume(1);
  };
  const bring = (sound: ArrayBuffer, to: AudioNode) => {
    const samples = toFloats(sound);
    if (samples.length === 0 || isClosed) return null;
    const buffer = voice.createBuffer(1, samples.length, VOICE_RATE);
    buffer.copyToChannel(samples, 0);
    const node = voice.createBufferSource();
    node.buffer = buffer;
    node.connect(to);
    return { node, duration: buffer.duration };
  };

  return {
    get takesTurns() {
      return takesTurns;
    },
    get settings() {
      const given = stream?.getAudioTracks()[0]?.getSettings();
      return {
        device: 'web',
        rate: ears.sampleRate,
        cancelsEcho: given?.echoCancellation === undefined ? null : given.echoCancellation !== false,
        suppressesNoise: given?.noiseSuppression ?? null,
        controlsGain: given?.autoGainControl ?? null,
      };
    },
    play: (sound) => {
      const piece = bring(sound, volume);
      if (!piece) return;
      const { node, duration } = piece;
      const startsAt = Math.max(endsAt, voice.currentTime + HEAD_START_S);
      endsAt = startsAt + duration;
      soundsUntil = Math.max(soundsUntil, endsAt);
      node.start(startsAt);
      playing.push(node);
      node.onended = () => {
        playing = playing.filter((other) => other !== node);
      };
    },
    chime: (sound) => {
      const piece = bring(sound, voice.destination);
      if (!piece) return;
      piece.node.start();
      soundsUntil = Math.max(soundsUntil, voice.currentTime + piece.duration);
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
      endsAt = soundsUntil = 0;
      goOn();
    },
    levels: () => ({ user: levelOf(userMeter), dolphin: isHeld ? 0 : levelOf(dolphinMeter) }),
    listenAgain: async () => {
      wakeUp();
      await listen().catch((error: unknown) => {
        throw problemWith(error);
      });
    },
    close,
  };
}

function problemWith(error: unknown): AudioError {
  const { name } = error as DOMException;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new AudioError(IN_ANOTHER_APP.test(navigator.userAgent) ? 'unsupported' : 'refused', error);
  }
  return new AudioError(name === 'NotFoundError' ? 'missing' : 'failed', error);
}
