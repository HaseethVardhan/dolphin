import { Platform } from 'react-native';
import {
  AudioContext,
  AudioManager,
  AudioRecorder,
  RecordingNotificationManager,
} from 'react-native-audio-api';

import {
  AudioError,
  type AudioHandlers,
  type CallAudio,
  loudness,
  MIC_CHUNK,
  MIC_RATE,
  toFloats,
  toInts,
  VOICE_RATE,
} from '@/lib/call/audio-types';
import { watchForSound } from '@/lib/call/deaf';
import { routeFor } from '@/lib/call/route';

/** Before Android 12 there is no way to ask for a call's sound, and with it for echo cancellation. */
const HEARS_ITSELF = Platform.OS === 'android' && Number(Platform.Version) < 31;
const TRY_AGAIN_MS = 1_000;

/** For Android. An iPhone has `defaultToSpeaker` for it. A phone that refuses still has the call, only quieter. */
async function askForLoudspeaker(): Promise<void> {
  const [{ availableOutputs }, current] = await Promise.all([
    AudioManager.getDevicesInfo(),
    AudioManager.getCommunicationDevice(),
  ]);
  const route = routeFor(availableOutputs, current);
  if (route) await AudioManager.setCommunicationDevice(route);
}

export async function openDeviceAudio({ onSound, onTaken, onDeaf }: AudioHandlers): Promise<CallAudio> {
  if ((await AudioManager.requestRecordingPermissions()) !== 'Granted') throw new AudioError('blocked');

  AudioManager.setSystemOptions({
    ios: {
      category: 'playAndRecord',
      mode: 'voiceChat',
      options: ['defaultToSpeaker', 'allowBluetoothHFP'],
      notifyOthersOnDeactivation: true,
    },
    ...(!HEARS_ITSELF && { android: { mode: 'inCommunication' as const } }),
  });
  const cleanUp: (() => unknown)[] = [];
  let isClosed = false;
  const close = () => {
    if (isClosed) return;
    isClosed = true;
    for (const undo of cleanUp.reverse()) {
      // Whatever fails here, the microphone must not stay on.
      void Promise.resolve().then(undo).catch(console.warn);
    }
  };

  try {
    await AudioManager.setAudioSessionActivity(true);
    cleanUp.push(() => AudioManager.setAudioSessionActivity(false));
    if (Platform.OS === 'android' && !HEARS_ITSELF) {
      await askForLoudspeaker().catch(console.warn);
      const routes = AudioManager.addSystemEventListener('routeChange', () => {
        if (!isClosed) askForLoudspeaker().catch(console.warn);
      });
      cleanUp.push(() => routes.remove());
    }

    const voice = new AudioContext({
      sampleRate: VOICE_RATE,
      ...(!HEARS_ITSELF && { androidOutputProfile: 'voiceCommunication' as const }),
    });
    cleanUp.push(() => voice.close());
    const queue = voice.createBufferQueueSource();
    const meter = voice.createAnalyser();
    meter.fftSize = 1_024;
    queue.connect(meter);
    meter.connect(voice.destination);

    let isStarted = false;
    let isHeld = false;
    let playsUntil = 0;
    let userLevel = 0;
    const wave = new Float32Array(meter.fftSize);
    const goOn = () => {
      if (isHeld) queue.resume();
      isHeld = false;
    };

    const watch = watchForSound(onDeaf);
    cleanUp.push(watch.stop);
    const recorder = new AudioRecorder({
      androidInputPreset: 'voiceCommunication',
      iosVoiceProcessing: true,
    });
    recorder.onAudioReady(
      { sampleRate: MIC_RATE, bufferLength: MIC_CHUNK, channelCount: 1 },
      ({ buffer, numFrames }) => {
        const samples = buffer.getChannelData(0).subarray(0, numFrames);
        watch.hear(samples.every((sample) => sample === 0));
        userLevel = loudness(samples);
        // Without echo cancellation Dolphin would answer itself. There the user taps to cut in.
        if (HEARS_ITSELF && Date.now() < playsUntil) return;
        onSound(toInts(samples));
      },
    );
    const listen = async () => {
      const started = await recorder.start();
      if (started.status === 'error') throw new Error(started.message);
    };
    // It stops when it cannot go on with a microphone that was just connected, which may need a moment.
    recorder.onError(() => {
      setTimeout(() => {
        if (!isClosed && !recorder.isRecording()) listen().catch(console.warn);
      }, TRY_AGAIN_MS);
    });
    await listen();
    cleanUp.push(() => recorder.stop());
    cleanUp.push(() => {
      recorder.clearOnAudioReady();
      recorder.clearOnError();
    });

    AudioManager.observeAudioInterruptions(true);
    const interruptions = AudioManager.addSystemEventListener('interruption', ({ type }) => {
      if (type === 'began') onTaken();
    });
    cleanUp.push(() => {
      interruptions.remove();
      AudioManager.observeAudioInterruptions(null);
    });

    if (Platform.OS === 'android') {
      // Android lets an app that is out of sight listen only while it says so.
      RecordingNotificationManager.show({
        title: 'On a call with Dolphin',
        contentText: 'Tap to go back to the call',
      }).catch(console.warn);
      cleanUp.push(() => RecordingNotificationManager.hide());
    }

    const bring = (sound: ArrayBuffer) => {
      const samples = toFloats(sound);
      if (samples.length === 0 || isClosed) return null;
      const buffer = voice.createBuffer(1, samples.length, VOICE_RATE);
      buffer.copyToChannel(samples, 0);
      return buffer;
    };

    return {
      takesTurns: HEARS_ITSELF,
      // The rest is for the phone to decide, and it does not say what it did.
      settings: { device: Platform.OS, rate: null, cancelsEcho: !HEARS_ITSELF, suppressesNoise: null, controlsGain: null },
      chime: (sound) => {
        const buffer = bring(sound);
        if (!buffer) return;
        const node = voice.createBufferSource();
        node.buffer = buffer;
        node.connect(voice.destination);
        node.start();
      },
      play: (sound) => {
        const buffer = bring(sound);
        if (!buffer) return;
        queue.enqueueBuffer(buffer);
        playsUntil = Math.max(playsUntil, Date.now()) + buffer.duration * 1_000;
        if (!isStarted) queue.start();
        isStarted = true;
      },
      hold: () => {
        if (isStarted && !isHeld) queue.pause();
        isHeld = isStarted;
      },
      goOn,
      drop: () => {
        queue.clearBuffers();
        playsUntil = 0;
        goOn();
      },
      levels: () => {
        meter.getFloatTimeDomainData(wave);
        return { user: userLevel, dolphin: isHeld ? 0 : loudness(wave) };
      },
      listenAgain: async () => {
        await recorder.stop();
        await listen().catch((error: unknown) => {
          throw new AudioError('failed', error);
        });
      },
      close,
    };
  } catch (error) {
    close();
    throw new AudioError('failed', error);
  }
}
