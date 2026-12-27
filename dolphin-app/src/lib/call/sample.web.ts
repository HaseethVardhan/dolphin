import { Asset } from 'expo-asset';

let playing: HTMLAudioElement | null = null;

/** Plays a short sound that is part of the app, in place of the one before. */
export async function playSample(source: number): Promise<void> {
  playing?.pause();
  playing = new Audio(Asset.fromModule(source).uri);
  await playing.play();
}

/** For a call, which would hear it. */
export function stopSample(): void {
  playing?.pause();
}
