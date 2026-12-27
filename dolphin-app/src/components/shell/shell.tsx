import { usePathname } from 'expo-router';
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { DolphinStage } from '@/components/shell/dolphin-stage';
import { MenuButton } from '@/components/shell/menu-button';
import { MenuCard } from '@/components/shell/menu-card';
import { MenuDragContext } from '@/components/shell/menu-drag';
import { MenuSheet } from '@/components/shell/menu-sheet';
import { useInert } from '@/components/shell/use-inert';
import { setPreference, usePreference } from '@/lib/preferences';
import { HAS_TOUCH } from '@/lib/touch';

/** Below this the menu takes the whole screen. */
const COMPACT = 768;
/** From here the menu fits beside the chat, which is 768 wide, and never lies over it. */
const ROOMY = 1210;
/** Less than the 10px after which iOS gives the finger to the list. */
const DRAG_START = 8;
/** A faster swipe opens or closes the menu wherever it is let go. */
const FLICK = 500;
const SLIDE = { duration: 440, easing: Easing.bezier(0.32, 0.72, 0, 1) };
/** `Keyboard` itself cannot go to the thread where a drag runs, but a function can be called back. */
function dismissKeyboard() {
  Keyboard.dismiss();
}

/** What stands around every screen: Dolphin at the top, and the menu on the left. */
export function Shell({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isCompact = width < COMPACT;
  const isRoomy = width >= ROOMY;
  const sizeClass = isCompact ? 'compact' : isRoomy ? 'roomy' : 'medium';
  const [lastSizeClass, setLastSizeClass] = useState(sizeClass);
  const staysOpen = usePreference('isMenuOpen');
  const [isOpenForNow, setIsOpenForNow] = useState(false);
  const isOpen = isRoomy ? staysOpen : isOpenForNow;
  const progress = useSharedValue(0);
  const progressAtStart = useSharedValue(0);
  const screen = useInert(isCompact && isOpen);
  const buttonRef = useRef<ComponentRef<typeof View>>(null);
  const pathname = usePathname();
  const [lastPathname, setLastPathname] = useState(pathname);

  function setIsOpen(next: boolean) {
    if (isRoomy) return setPreference('isMenuOpen', next);
    if (isCompact) {
      if (next) dismissKeyboard();
      progress.set(withTiming(next ? 1 : 0, SLIDE));
    }
    setIsOpenForNow(next);
  }
  const close = () => setIsOpen(false);

  const drag = usePanGesture({
    // With a mouse, a drag to the right is there to select text.
    enabled: isCompact && HAS_TOUCH,
    activeOffsetX: isOpen ? -DRAG_START : DRAG_START,
    failOffsetY: [-DRAG_START, DRAG_START],
    onActivate: () => {
      progressAtStart.set(progress.get());
      scheduleOnRN(dismissKeyboard);
    },
    onUpdate: ({ translationX }) => {
      const dragged = progressAtStart.get() + translationX / width;
      progress.set(Math.min(1, Math.max(0, dragged)));
    },
    onDeactivate: ({ velocityX }) => {
      const isFlick = Math.abs(velocityX) > FLICK;
      const willOpen = isFlick ? velocityX > 0 : progress.get() > 0.4;
      progress.set(
        withSpring(willOpen ? 1 : 0, {
          duration: 420,
          dampingRatio: 1,
          velocity: velocityX / width,
          overshootClamping: true,
        }),
      );
      scheduleOnRN(setIsOpenForNow, willOpen);
    },
  });

  // A window can grow or shrink while the menu is open.
  if (sizeClass !== lastSizeClass) {
    setLastSizeClass(sizeClass);
    setIsOpenForNow(false);
  }
  useEffect(() => progress.set(0), [sizeClass, progress]);

  // The browser's back button changes the screen under it, and so does Dolphin when it leads to the chat.
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setIsOpenForNow(false);
  }
  useEffect(() => progress.set(withTiming(0, SLIDE)), [pathname, progress]);

  useEffect(() => {
    if (!isOpen || isRoomy) return;
    if (Platform.OS === 'web') {
      const closeOnEscape = ({ key }: KeyboardEvent) => {
        if (key !== 'Escape') return;
        setIsOpen(false);
        // What had it is out of reach now.
        buttonRef.current?.focus();
      };
      window.addEventListener('keydown', closeOnEscape);
      return () => window.removeEventListener('keydown', closeOnEscape);
    }
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setIsOpen(false);
      return true;
    });
    return () => back.remove();
  });

  const screenStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.get() * 0.7,
    transform: [{ translateX: progress.get() * width * 0.24 }],
  }));

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <GestureDetector gesture={drag} touchAction="pan-y" userSelect="auto">
        <View className="flex-1 overflow-hidden bg-background">
          {/* First in the reading order, though they stand on top. */}
          {isCompact ? (
            <View className="absolute z-30" style={{ top: insets.top + 8, left: insets.left + 8 }}>
              <MenuButton ref={buttonRef} isOpen={isOpen} onPress={() => setIsOpen(!isOpen)} />
            </View>
          ) : (
            <MenuCard
              isOpen={isOpen}
              isRoomy={isRoomy}
              onToggle={() => setIsOpen(!isOpen)}
              onClose={close}
              buttonRef={buttonRef}
            />
          )}
          <DolphinStage />
          <Animated.View {...screen} style={[{ flex: 1 }, screenStyle]}>
            <MenuDragContext value={drag}>{children}</MenuDragContext>
          </Animated.View>
          {isCompact ? (
            <MenuSheet progress={progress} width={width} isOpen={isOpen} onClose={close} />
          ) : null}
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}
