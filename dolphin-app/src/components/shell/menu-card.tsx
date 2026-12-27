import { type ComponentRef, type Ref, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CommandButton } from '@/components/shell/command-menu';
import { MENU_BUTTON, MenuButton } from '@/components/shell/menu-button';
import { MenuList } from '@/components/shell/menu-list';
import { useInert } from '@/components/shell/use-inert';
import { EASE_DRAWER, EASE_OUT } from '@/components/ui/motion';

const WIDTH = 188;

interface MenuCardProps {
  isOpen: boolean;
  /** There is room beside the chat, so the menu can stay open. */
  isRoomy: boolean;
  onToggle: () => void;
  onClose: () => void;
  buttonRef: Ref<ComponentRef<typeof View>>;
}

/**
 * The menu beside or over the chat. In the free margin it is only words, because what is always there
 * must not ask to be looked at. Over the chat it needs a card behind it, which grows out of the button.
 */
export function MenuCard({ isOpen, isRoomy, onToggle, onClose, buttonRef }: MenuCardProps) {
  const insets = useSafeAreaInsets();
  const isMotionReduced = useReducedMotion();
  const content = useInert(!isOpen);
  const [contentHeight, setContentHeight] = useState(232);
  const isOnGlass = isOpen && !isRoomy;

  return (
    <>
      {isOnGlass ? (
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
            width: isOpen ? WIDTH : MENU_BUTTON,
            height: MENU_BUTTON + (isOpen ? contentHeight : 0),
          },
          !isMotionReduced && {
            transitionProperty: ['width', 'height'],
            transitionDuration: isOpen ? '420ms' : '300ms',
            transitionTimingFunction: EASE_DRAWER,
          },
        ]}>
        <Animated.View
          pointerEvents="none"
          style={[
            { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
            { opacity: isOnGlass ? 1 : 0 },
            !isMotionReduced && { transitionProperty: 'opacity', transitionDuration: '180ms' },
          ]}>
          <View className="flex-1 rounded-[20px] border border-border bg-card shadow-dock web:bg-card/80 web:backdrop-blur-xl" />
        </Animated.View>
        <View role="navigation" aria-label="Menu" className="flex-1">
          <View className="self-start">
            <MenuButton
              ref={buttonRef}
              isOpen={isOpen}
              look={isRoomy ? 'quiet' : 'cross'}
              onPress={onToggle}
            />
          </View>
          <Animated.View
            {...content}
            onLayout={({ nativeEvent }) => setContentHeight(nativeEvent.layout.height)}
            style={[
              { position: 'absolute', top: MENU_BUTTON, left: 0, width: WIDTH },
              { opacity: isOpen ? 1 : 0, transform: [{ translateX: isOpen ? 0 : -10 }] },
              !isMotionReduced && {
                transitionProperty: ['opacity', 'transform'],
                transitionDuration: isOpen ? '340ms' : '140ms',
                transitionDelay: isOpen ? '50ms' : '0ms',
                transitionTimingFunction: EASE_OUT,
              },
            ]}>
            <View className="pb-2 pl-3 pt-1">
              <MenuList size={isRoomy ? 'sm' : 'md'} onNavigate={isRoomy ? undefined : onClose} />
              <CommandButton />
            </View>
          </Animated.View>
        </View>
      </Animated.View>
    </>
  );
}
