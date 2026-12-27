import { Asset } from 'expo-asset';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type VoiceId, VOICES } from '@/lib/call/voices';

const PARTS_A_SECOND = 40;

/** How loud a sound is over time, from 0 to 1. */
async function loudnessOf(sound: ArrayBuffer): Promise<number[]> {
  const decoded = await new OfflineAudioContext(1, 1, 24_000).decodeAudioData(sound);
  const samples = decoded.getChannelData(0);
  const length = Math.floor(decoded.sampleRate / PARTS_A_SECOND);
  const parts = Array.from({ length: Math.ceil(samples.length / length) }, (_, part) => {
    let sum = 0;
    for (let index = part * length; index < (part + 1) * length; index++) sum += (samples[index] ?? 0) ** 2;
    return Math.sqrt(sum / length);
  });
  const most = Math.max(...parts, 0.001);
  return parts.map((part) => part / most);
}

/** Lets visitors hear the voices of Dolphin, one at a time. */
export function useVoice() {
  const [playing, setPlaying] = useState<VoiceId | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loudnessRef = useRef<number[]>([]);

  const stop = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    loudnessRef.current = [];
    setPlaying(null);
  }, []);
  useEffect(() => () => audioRef.current?.pause(), []);

  const toggle = useCallback(
    (id: VoiceId) => {
      const isStopping = playing === id;
      stop();
      if (isStopping) return;
      const url = Asset.fromModule(VOICES.find((voice) => voice.id === id)!.sample).uri;
      const audio = new Audio(url);
      const isCurrent = () => audioRef.current === audio;
      audioRef.current = audio;
      setPlaying(id);
      audio.onended = () => isCurrent() && stop();
      audio.play().catch((cause) => {
        console.warn(cause);
        if (isCurrent()) stop();
      });
      // Only the picture needs it, so the voice does not wait for it.
      fetch(url)
        .then((response) => response.arrayBuffer())
        .then(loudnessOf)
        .then((loudness) => {
          if (isCurrent()) loudnessRef.current = loudness;
        })
        .catch(console.warn);
    },
    [playing, stop],
  );

  /** How loud it was so many milliseconds ago. */
  const levelAt = useCallback((ago: number) => {
    const seconds = (audioRef.current?.currentTime ?? 0) - ago / 1000;
    return seconds < 0 ? 0 : (loudnessRef.current[Math.floor(seconds * PARTS_A_SECOND)] ?? 0);
  }, []);

  return { playing, toggle, levelAt };
}
