import { usePathname } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/shell/avatar';
import { MENU_BUTTON, MenuButton } from '@/components/shell/menu-button';
import { SectionLink } from '@/components/shell/section-link';
import { SECTIONS } from '@/components/shell/sections';
import { useInert } from '@/components/shell/use-inert';
import { Icon } from '@/components/ui/icon';
import { EASE_DRAWER, EASE_OUT } from '@/components/ui/motion';
import { cn, FOCUS_RING_INSET, HOVER } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { useAuth } from '@/providers/auth-provider';

const WIDTH = 224;
const ROW = 38;

interface MenuCardProps {
  isOpen: boolean;
  /** There is room beside the chat, so the card can stay open. */
  isRoomy: boolean;
  onToggle: () => void;
  onClose: () => void;
}

/** A small card that grows out of its own button. */
export function MenuCard({ isOpen, isRoomy, onToggle, onClose }: MenuCardProps) {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { user } = useAuth();
  const isMotionReduced = useReducedMotion();
  const content = useInert(!isOpen);
  const [contentHeight, setContentHeight] = useState(ROW * SECTIONS.length + 72);
  const current = SECTIONS.findIndex(({ href }) => href === pathname);
  const email = user?.email ?? 'Your account';
  const closeAfter = isRoomy ? undefined : onClose;

  return (
    <>
      {isOpen && !isRoomy ? (
        <Pressable
          accessibilityLabel="Close menu"
          onPress={onClose}
          className="absolute inset-0 z-30 web:cursor-default web:outline-none"
          tabIndex={-1}
        />
      ) : null}
      <Animated.View
        style={[
          { position: 'absolute', zIndex: 30, top: insets.top + 12, left: insets.left + 12 },
          {
            width: isOpen ? WIDTH : MENU_BUTTON + 2,
            height: MENU_BUTTON + 2 + (isOpen ? contentHeight : 0),
          },
          !isMotionReduced && {
            transitionProperty: ['width', 'height'],
            transitionDuration: isOpen ? '420ms' : '300ms',
            transitionTimingFunction: EASE_DRAWER,
          },
        ]}>
        <View
          role="navigation"
          aria-label="Menu"
          className={cn(
            'flex-1 overflow-hidden rounded-[21px] border border-border bg-card web:transition-shadow web:duration-300',
            isOpen && 'shadow-float',
          )}>
          <View className="self-start">
            <MenuButton isOpen={isOpen} onPress={onToggle} />
          </View>
          <Animated.View
            {...content}
            onLayout={({ nativeEvent }) => setContentHeight(nativeEvent.layout.height)}
            style={[
              { position: 'absolute', top: MENU_BUTTON, left: 0, width: WIDTH - 2 },
              { opacity: isOpen ? 1 : 0, transform: [{ translateY: isOpen ? 0 : -8 }] },
              !isMotionReduced && {
                transitionProperty: ['opacity', 'transform'],
                transitionDuration: isOpen ? '320ms' : '120ms',
                transitionDelay: isOpen ? '60ms' : '0ms',
                transitionTimingFunction: EASE_OUT,
              },
            ]}>
            <View className="px-1.5 pt-1">
              <Animated.View
                style={[
                  { position: 'absolute', top: 4, left: 6, right: 6, height: ROW },
                  {
                    opacity: current < 0 ? 0 : 1,
                    transform: [{ translateY: Math.max(current, 0) * ROW }],
                  },
                  !isMotionReduced && {
                    transitionProperty: ['transform', 'opacity'],
                    transitionDuration: '300ms',
                    transitionTimingFunction: EASE_OUT,
                  },
                ]}>
                <View className="flex-1 rounded-[14px] bg-accent" />
              </Animated.View>
              {SECTIONS.map(({ href, label, icon }, index) => (
                <SectionLink
                  key={href}
                  href={href}
                  isCurrent={index === current}
                  onNavigate={closeAfter}
                  className={cn('rounded-[14px]', FOCUS_RING_INSET)}
                  surfaceClassName="h-[38px] flex-row items-center gap-2.5 px-2.5">
                  <Icon
                    name={icon}
                    className={index === current ? 'text-foreground' : 'text-muted-foreground'}
                  />
                  <Text variant="label" tone={index === current ? 'default' : 'soft'}>
                    {label}
                  </Text>
                </SectionLink>
              ))}
            </View>
            <View className="mx-3 mt-1.5 h-px bg-border" />
            <View className="p-1.5">
              <SectionLink
                href="/settings"
                accessibilityLabel={`Settings, ${email}`}
                isCurrent={pathname === '/settings'}
                onNavigate={closeAfter}
                className={cn('rounded-[14px]', FOCUS_RING_INSET)}
                surfaceClassName={cn(
                  'h-11 flex-row items-center gap-2.5 rounded-[14px] px-2 web:hover:bg-accent',
                  pathname === '/settings' && 'bg-accent',
                  HOVER,
                )}>
                <Avatar email={email} />
                <Text variant="small" className="min-w-0 flex-1" numberOfLines={1}>
                  {email}
                </Text>
                <Icon name="sliders" className="text-muted-foreground" />
              </SectionLink>
            </View>
          </Animated.View>
        </View>
      </Animated.View>
    </>
  );
}
