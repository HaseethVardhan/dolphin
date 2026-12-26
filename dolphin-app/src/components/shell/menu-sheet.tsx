import { ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useStageHeight } from '@/components/shell/dolphin-stage';
import { MENU_BUTTON } from '@/components/shell/menu-button';
import { MenuList } from '@/components/shell/menu-list';
import { useInert } from '@/components/shell/use-inert';

/** Below this, as on a phone held sideways, the list needs the height beside Dolphin too. */
const SHORT = 480;

interface MenuSheetProps {
  /** 0 when closed and 1 when open. A finger can hold it anywhere between. */
  progress: SharedValue<number>;
  width: number;
  isOpen: boolean;
  onClose: () => void;
}

/** The menu on a phone: the whole screen, in from the left, with the list where the thumb is. */
export function MenuSheet({ progress, width, isOpen, onClose }: MenuSheetProps) {
  const insets = useSafeAreaInsets();
  const stageHeight = useStageHeight();
  const isShort = useWindowDimensions().height < SHORT;
  const content = useInert(!isOpen);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.get() - 1) * width }],
    // Out of the way when closed, so nothing of it shows while the window changes its size.
    opacity: progress.get() === 0 ? 0 : 1,
  }));

  // Almost stands still while the edge of the sheet passes over it, so it is read as it appears.
  const listStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.get() * 1.6),
    transform: [{ translateX: (1 - progress.get()) * width * 0.8 }],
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
          contentContainerClassName="grow justify-end px-6"
          contentContainerStyle={{
            paddingTop: isShort ? insets.top + MENU_BUTTON + 24 : stageHeight + 20,
            paddingBottom: Math.max(insets.bottom, 16) + (isShort ? 0 : 28),
          }}>
          <Animated.View style={listStyle}>
            <MenuList size={isShort ? 'md' : 'lg'} onNavigate={onClose} />
          </Animated.View>
        </ScrollView>
      </View>
    </Animated.View>
  );
}
