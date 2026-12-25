import { usePathname } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/shell/avatar';
import { useStageHeight } from '@/components/shell/dolphin-stage';
import { SectionLink } from '@/components/shell/section-link';
import { SECTIONS } from '@/components/shell/sections';
import { useInert } from '@/components/shell/use-inert';
import { Icon } from '@/components/ui/icon';
import { cn, FOCUS_RING_INSET } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { useAuth } from '@/providers/auth-provider';

interface MenuSheetProps {
  /** 0 when closed and 1 when open. A finger can hold it anywhere between. */
  progress: SharedValue<number>;
  width: number;
  isOpen: boolean;
  onClose: () => void;
}

/** The menu on a phone: the whole screen, in from the left. */
export function MenuSheet({ progress, width, isOpen, onClose }: MenuSheetProps) {
  const insets = useSafeAreaInsets();
  const stageHeight = useStageHeight();
  const pathname = usePathname();
  const { user } = useAuth();
  const content = useInert(!isOpen);
  const email = user?.email ?? 'Your account';
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.get() - 1) * width }],
    // Out of the way when closed, so nothing of it shows while the window changes its size.
    opacity: progress.get() === 0 ? 0 : 1,
  }));

  return (
    <Animated.View
      {...content}
      style={[{ position: 'absolute', zIndex: 10, top: 0, bottom: 0, left: 0, width }, style]}>
      <View
        role="navigation"
        aria-label="Menu"
        className="flex-1 overflow-hidden border-r border-border bg-background">
        <ScrollView
          contentContainerClassName="grow justify-between gap-8 px-5"
          contentContainerStyle={{
            paddingTop: stageHeight + 20,
            paddingBottom: Math.max(insets.bottom, 16) + 4,
          }}>
          <View>
            {SECTIONS.map(({ href, label, icon }, index) => {
              const isCurrent = href === pathname;
              return (
                <Trailing key={href} progress={progress} width={width} index={index}>
                  <SectionLink
                    href={href}
                    isCurrent={isCurrent}
                    onNavigate={onClose}
                    className={cn('rounded-2xl', FOCUS_RING_INSET)}
                    surfaceClassName="h-[60px] flex-row items-center gap-4">
                    <Icon
                      name={icon}
                      size={22}
                      className={isCurrent ? 'text-foreground' : 'text-muted-foreground'}
                    />
                    <Text
                      variant="display"
                      tone={isCurrent ? 'default' : 'muted'}
                      className="flex-1">
                      {label}
                    </Text>
                    {isCurrent ? <View className="size-2 rounded-full bg-foreground" /> : null}
                  </SectionLink>
                </Trailing>
              );
            })}
          </View>
          <Trailing progress={progress} width={width} index={SECTIONS.length}>
            <SectionLink
              href="/settings"
              accessibilityLabel={`Settings, ${email}`}
              isCurrent={pathname === '/settings'}
              onNavigate={onClose}
              className={cn('rounded-full', FOCUS_RING_INSET)}
              surfaceClassName="h-14 flex-row items-center gap-3 rounded-full border border-border bg-card pl-3 pr-5">
              <Avatar email={email} />
              <Text className="min-w-0 flex-1" numberOfLines={1}>
                {email}
              </Text>
              <Icon name="sliders" size={18} className="text-muted-foreground" />
            </SectionLink>
          </Trailing>
        </ScrollView>
      </View>
    </Animated.View>
  );
}

/** Almost stands still while the edge of the sheet passes over it, so it is read as it appears. */
function Trailing({
  progress,
  width,
  index,
  children,
}: {
  progress: SharedValue<number>;
  width: number;
  index: number;
  children: ReactNode;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.get() * 1.6),
    transform: [{ translateX: (1 - progress.get()) * (width * 0.85 - index * 16) }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}
