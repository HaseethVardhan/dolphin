import { Asset } from 'expo-asset';
import { TurboModuleRegistry } from 'react-native';

let stop = () => {};

/** Plays a short sound that is part of the app, in place of the one before. See `audio.ts` for why it loads its library here. */
export async function playSample(source: number): Promise<void> {
  stop();
  let isStopped = false;
  stop = () => {
    isStopped = true;
  };
  const { localUri, uri } = await Asset.fromModule(source).downloadAsync();
  const file = localUri ?? uri;

  if (TurboModuleRegistry.get('AudioAPIModule')) {
    const { AudioContext } = await import('react-native-audio-api');
    const context = new AudioContext();
    const node = context.createBufferSource();
    const close = () => void context.close().catch(() => {});
    node.buffer = await context.decodeAudioData(file);
    if (isStopped) return close();
    node.connect(context.destination);
    node.onended = close;
    stop = () => node.stop();
    node.start();
    return;
  }
  const { createAudioPlayer, setAudioModeAsync } = await import('expo-audio');
  await setAudioModeAsync({ playsInSilentMode: true });
  if (isStopped) return;
  const player = createAudioPlayer({ uri: file });
  const ended = player.addListener('playbackStatusUpdate', ({ didJustFinish }) => {
    if (didJustFinish) stop();
  });
  stop = () => {
    stop = () => {};
    ended.remove();
    player.remove();
  };
  player.play();
}

/** For a call, which would hear it. */
export function stopSample(): void {
  stop();
}
