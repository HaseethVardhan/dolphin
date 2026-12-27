import { Pressable, useWindowDimensions, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Press } from '@/components/ui/motion';
import { pressOnSpace } from '@/components/ui/press-on-space';
import { Segmented } from '@/components/ui/segmented';
import { cn, FOCUS_RING, FOCUS_RING_INSET, HOVER } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { playSample } from '@/lib/call/sample';
import { PACES, type VoiceId, VOICES } from '@/lib/call/voices';
import { setPreference, usePreference } from '@/lib/preferences';
import { useCall } from '@/providers/call-provider';

const SHORT = 420;

const GROUPS = [
  { title: 'Male', voices: VOICES.filter(({ isWoman }) => !isWoman) },
  { title: 'Female', voices: VOICES.filter(({ isWoman }) => isWoman) },
];

function PacePicker() {
  const pace = usePreference('callPace');

  return (
    <Segmented
      label="How fast Dolphin speaks"
      options={[...PACES]}
      value={pace}
      onChange={(next) => setPreference('callPace', next)}
    />
  );
}

/** For the settings. A tap picks a voice and lets the user hear it. */
export function VoiceList() {
  const picked = usePreference('voice');
  const { state } = useCall();
  const isOnCall = state !== null && state.phase !== 'ended';

  function pick(id: VoiceId, sample: number) {
    setPreference('voice', id);
    // On a call Dolphin itself says how it sounds now.
    if (!isOnCall) playSample(sample).catch(console.warn);
  }

  return (
    <View className="gap-4">
      <View aria-label="Dolphin’s voice" role="radiogroup" className="gap-4">
        {GROUPS.map(({ title, voices }) => (
          <View key={title} className="gap-1">
            <Text variant="note" tone="muted">
              {title}
            </Text>
            <View className="-mx-2">
              {voices.map(({ id, name, about, sample }) => (
                <Pressable
                  key={id}
                  accessibilityHint="Picks this voice and plays a sample"
                  accessibilityLabel={`${name}. ${about}`}
                  accessibilityRole="radio"
                  aria-checked={id === picked}
                  onPress={() => pick(id, sample)}
                  {...pressOnSpace(() => pick(id, sample))}
                  className={cn(
                    'min-h-11 flex-row items-center gap-3 rounded-xl px-2 py-1.5 active:bg-accent web:hover:bg-accent',
                    FOCUS_RING_INSET,
                    HOVER,
                  )}>
                  <View
                    className={cn(
                      'size-8 items-center justify-center rounded-full',
                      id === picked ? 'bg-primary' : 'bg-muted',
                    )}>
                    <Icon
                      name={id === picked ? 'check' : 'play'}
                      size={14}
                      className={id === picked ? 'text-primary-foreground' : 'text-soft-foreground'}
                    />
                  </View>
                  <Text variant="title" className="min-w-[72px]">
                    {name}
                  </Text>
                  <Text variant="small" tone="soft" className="flex-1">
                    {about}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </View>
      <PacePicker />
    </View>
  );
}

/** For a call, where Dolphin itself says how it sounds now. */
export function VoiceChips() {
  const picked = usePreference('voice');
  // On a phone on its side the message box is right below.
  const isShort = useWindowDimensions().height < SHORT;

  return (
    <View className="gap-3">
      <View aria-label="Dolphin’s voice" role="radiogroup" className="gap-1.5">
        {GROUPS.map(({ title, voices }) => (
          <View key={title} className="gap-1">
            {isShort ? null : (
              <Text variant="note" tone="muted" className="pl-1">
                {title}
              </Text>
            )}
            <View className="flex-row gap-1.5">
              {voices.map(({ id, name }) => (
                <Press
                  key={id}
                  accessibilityLabel={`${name}, ${title.toLowerCase()}`}
                  accessibilityRole="radio"
                  aria-checked={id === picked}
                  onPress={() => setPreference('voice', id)}
                  {...pressOnSpace(() => setPreference('voice', id))}
                  className={cn('flex-1 rounded-full', FOCUS_RING)}
                  surfaceClassName={cn(
                    'min-h-9 items-center justify-center rounded-full py-1.5',
                    id === picked ? 'bg-primary' : 'bg-muted web:hover:bg-accent',
                    HOVER,
                  )}>
                  <Text variant="label" tone={id === picked ? 'onPrimary' : 'default'}>
                    {name}
                  </Text>
                </Press>
              ))}
            </View>
          </View>
        ))}
      </View>
      <PacePicker />
    </View>
  );
}
