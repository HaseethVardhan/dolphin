import { useEffect, useId } from 'react';
import type { ColorValue } from 'react-native';
import Animated, { useAnimatedProps, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { withUniwind } from 'uniwind';

import { drawWave, STEP_MS, STROKE, WAVE_HEIGHT, withLevel } from '@/lib/dictation/wave';

const AnimatedPath = Animated.createAnimatedComponent(Path);
/** How long the wave takes to fill the line when it begins. */
const FILL_MS = 520;
/** A longer gap means that the app was away, and the wave goes on from where it was. */
const LONGEST_STEP_MS = 50;

export interface VoiceWaveProps {
  width: number;
  /** How loud the user is right now, from 0 to 1. */
  getLevel: () => number;
  /** Not once it has faded out, or it would be work that nobody sees. */
  isRunning: boolean;
}

/** The voice of the user on its way through the message box. It is drawn on the UI thread, so words that come do not stop it. */
export function VoiceWave({ width, getLevel, isRunning }: VoiceWaveProps) {
  const path = useSharedValue('');
  const loudest = useSharedValue(0);
  const wave = useSharedValue({ levels: [] as number[], count: 0, step: 0, gone: 0 });

  const frames = useFrameCallback(({ timeSincePreviousFrame }) => {
    const passed = Math.min(LONGEST_STEP_MS, timeSincePreviousFrame ?? 0);
    wave.modify((current) => {
      'worklet';
      current.gone += passed;
      current.step += passed / STEP_MS;
      if (current.step >= 1) {
        current.step -= 1;
        current.count += 1;
        current.levels = withLevel(current.levels, loudest.get(), current.count, width);
        loudest.set(0);
      }
      const left = 1 - Math.min(1, current.gone / FILL_MS);
      path.set(drawWave(current.levels, width, current.step, current.gone / 1_000, 1 - left ** 3));
      return current;
    }, false);
  }, false);

  useEffect(() => {
    if (!isRunning) return;
    wave.set({ levels: [], count: 0, step: 0, gone: 0 });
    frames.setActive(true);
    let request = requestAnimationFrame(function listen() {
      request = requestAnimationFrame(listen);
      loudest.set(Math.max(loudest.get(), getLevel()));
    });
    return () => {
      cancelAnimationFrame(request);
      frames.setActive(false);
    };
  }, [frames, getLevel, isRunning, loudest, wave]);

  const animatedProps = useAnimatedProps(() => ({ d: path.get() }));
  return <Wave className="text-foreground" width={width} animatedProps={animatedProps} />;
}

interface WaveProps {
  width: number;
  animatedProps: ReturnType<typeof useAnimatedProps<{ d: string }>>;
  color?: ColorValue;
}

const Wave = withUniwind(
  function Wave({ width, animatedProps, color }: WaveProps) {
    const fadeId = `wave-${useId().replace(/\W/g, '')}`;

    return (
      <Svg aria-hidden width={width} height={WAVE_HEIGHT} fill="none">
        <Defs>
          <LinearGradient id={fadeId} gradientUnits="userSpaceOnUse" x1={0} x2={width} y1={0} y2={0}>
            <Stop offset={0} stopColor={color} stopOpacity={0} />
            <Stop offset={0.45} stopColor={color} stopOpacity={0.55} />
            <Stop offset={1} stopColor={color} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <AnimatedPath
          animatedProps={animatedProps}
          stroke={`url(#${fadeId})`}
          strokeLinecap="round"
          strokeWidth={STROKE}
        />
      </Svg>
    );
  },
  { color: { fromClassName: 'className', styleProperty: 'color' } },
);
