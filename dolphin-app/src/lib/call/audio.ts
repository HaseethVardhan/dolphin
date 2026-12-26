import { TurboModuleRegistry } from 'react-native';

import { AudioError, type AudioHandlers, type CallAudio } from '@/lib/call/audio-types';

/**
 * Neither is loaded before the first call: a native library that is not in the app throws as soon as it is
 * imported, and would take every screen with it. Expo Go has only what Expo puts into it.
 */
export async function openCallAudio(handlers: AudioHandlers): Promise<CallAudio> {
  if (TurboModuleRegistry.get('AudioAPIModule')) {
    const { openDeviceAudio } = await import('@/lib/call/audio-device');
    return openDeviceAudio(handlers);
  }
  const expoGo = await import('@/lib/call/audio-expo-go').catch((error: unknown) => {
    throw new AudioError('outdated', error);
  });
  return expoGo.openExpoGoAudio(handlers);
}
