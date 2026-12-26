import type { ComponentRef, ReactNode, Ref } from 'react';
import type { ScrollView, ScrollViewProps } from 'react-native';
import {
  KeyboardChatScrollView,
  KeyboardController,
  type KeyboardChatScrollViewRef,
  KeyboardStickyView,
} from 'react-native-keyboard-controller';
import type { SharedValue } from 'react-native-reanimated';

export { KeyboardProvider } from 'react-native-keyboard-controller';

/** What stands at the bottom, over the end of the content. */
export interface Dock {
  /**
   * In a long chat only the web keeps it up to date, because each change renders the screen again. In
   * the apps it is the height of an empty message box there.
   */
  height: number;
  sharedHeight: SharedValue<number>;
  /** How much closer it comes to the keyboard than to the bottom of the screen. */
  offset: number;
}

interface KeyboardDockProps {
  /** How much closer to the keyboard the dock comes than to the bottom of the screen. */
  offset: number;
  children: ReactNode;
}

/** Stands at the bottom of the screen, and rides on the keyboard, frame by frame. */
export function KeyboardDock({ offset, children }: KeyboardDockProps) {
  return (
    <KeyboardStickyView
      offset={{ closed: 0, opened: offset }}
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
      {children}
    </KeyboardStickyView>
  );
}

export interface DockedScrollViewProps extends Omit<ScrollViewProps, 'ref'> {
  ref?: Ref<ComponentRef<typeof ScrollView>>;
  /** The content ends above it. */
  dock: Dock;
  /** Room to leave between the two. */
  endSpace: number;
  /** Its content fills the screen, so it has to end above the dock and not only scroll there. */
  isFilled?: boolean;
}

/** Moves its content together with the dock, in the same frame, so neither trails the other. */
export function DockedScrollView({
  ref,
  dock,
  endSpace,
  isFilled = false,
  contentContainerStyle,
  ...props
}: DockedScrollViewProps) {
  return (
    <KeyboardChatScrollView
      ref={ref as Ref<KeyboardChatScrollViewRef>}
      automaticallyAdjustContentInsets={false}
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={[
        contentContainerStyle,
        { paddingBottom: endSpace + (isFilled ? dock.height : 0) },
      ]}
      extraContentPadding={isFilled ? undefined : dock.sharedHeight}
      offset={dock.offset}
      {...props}
    />
  );
}

/** How far the keyboard reaches up the screen now. */
export function keyboardHeight(): number {
  return KeyboardController.isVisible() ? KeyboardController.state().height : 0;
}
