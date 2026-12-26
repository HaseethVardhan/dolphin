import {
  AudioModule,
  type AudioStreamBuffer,
  createAudioPlayer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  setIsAudioActiveAsync,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';

import {
  AudioError,
  type AudioHandlers,
  type CallAudio,
  loudness,
  MIC_RATE,
  toFloats,
  toInts,
  toRate,
  toWav,
  VOICE_RATE,
} from '@/lib/call/audio-types';
import { createWalkieTalkie } from '@/lib/call/walkie-talkie';

/** A player that does not say that it is done is taken for done this long after it should be. */
const LATE_MS = 700;
/** A player that is not playing by now needs another push. */
const STUCK_MS = 400;
const SILENCE = new Uint8Array(VOICE_RATE * 2 * 0.1);

/**
 * For trying calls in Expo Go, which has none of our own native code. There the microphone rests while
 * Dolphin speaks, and a tap on Dolphin cuts it off. `expo-audio` is not part of the apps we build.
 */
export async function openExpoGoAudio({ onSound }: AudioHandlers): Promise<CallAudio> {
  const { granted } = await requestRecordingPermissionsAsync();
  if (!granted) throw new AudioError('blocked');

  let userLevel = 0;
  let isClosed = false;
  let finish: (() => void) | null = null;
  // eslint-disable-next-line import/namespace -- the native module has it, as `useAudioStream` shows
  const stream = new AudioModule.AudioStream({ sampleRate: MIC_RATE, channels: 1, encoding: 'int16' });
  // An iPhone turns all sound off a moment after the microphone rests, which is when Dolphin begins to speak.
  // It does not while there is a player that asks for this and has played before.
  const player = createAudioPlayer(null, { updateInterval: 100, keepAudioSessionActive: true });
  const heard = stream.addListener('audioStreamBuffer', ({ data, sampleRate }: AudioStreamBuffer) => {
    const samples = toRate(toFloats(data), sampleRate, MIC_RATE);
    userLevel = loudness(samples);
    onSound(sampleRate === MIC_RATE ? data : toInts(samples));
  });
  const played = player.addListener('playbackStatusUpdate', ({ didJustFinish }) => {
    if (didJustFinish) finish?.();
  });

  const radio = {
    listen: async () => {
      if (!stream.isStreaming && !isClosed) await stream.start();
    },
    speak: async (sound: Uint8Array) => {
      userLevel = 0;
      if (stream.isStreaming) stream.stop();
      // Listening leaves an iPhone in a mode in which nothing can be heard.
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' });
      const file = new File(Paths.cache, `dolphin-${Date.now()}.wav`);
      await file.write(toWav(sound, VOICE_RATE));
      try {
        await new Promise<void>((resolve) => {
          const ms = (sound.length / 2 / VOICE_RATE) * 1_000 + LATE_MS;
          let late = setTimeout(() => finish?.(), ms);
          const stuck = setTimeout(() => {
            if (player.playing) return;
            clearTimeout(late);
            late = setTimeout(() => finish?.(), ms);
            setIsAudioActiveAsync(true)
              .then(() => {
                if (!isDone) player.play();
              })
              .catch(console.warn);
          }, STUCK_MS);
          let isDone = false;
          finish = () => {
            isDone = true;
            clearTimeout(late);
            clearTimeout(stuck);
            resolve();
          };
          if (isClosed) return finish();
          player.replace({ uri: file.uri });
          player.play();
        });
      } finally {
        finish = null;
        try {
          file.delete();
        } catch {
          // The system empties this folder by itself.
        }
      }
    },
    hush: () => {
      player.pause();
      finish?.();
    },
    close: () => {
      isClosed = true;
      heard.remove();
      played.remove();
      if (stream.isStreaming) stream.stop();
      player.pause();
      finish?.();
      player.remove();
      stream.release();
    },
  };

  try {
    await radio.speak(SILENCE);
    await radio.listen();
  } catch (error) {
    radio.close();
    throw new AudioError('failed', error);
  }
  return createWalkieTalkie(radio, { getUserLevel: () => userLevel, onProblem: console.warn });
}
