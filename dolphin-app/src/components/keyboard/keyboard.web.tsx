import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';

import type { DockedScrollViewProps } from '@/components/keyboard/keyboard';

/** The browser keeps the page above its keyboard by itself. */
export function KeyboardProvider({ children }: { children: ReactNode }) {
  return children;
}

export function KeyboardDock({ children }: { offset: number; children: ReactNode }) {
  return (
    <View className="absolute inset-x-0 bottom-0" pointerEvents="box-none">
      {children}
    </View>
  );
}

export function DockedScrollView({
  dock,
  endSpace,
  isFilled: _isFilled,
  contentContainerStyle,
  style,
  ...props
}: DockedScrollViewProps) {
  const covered = endSpace + dock.height;
  return (
    <ScrollView
      // What gets the focus must not stay behind Dolphin or the message box, which lie over the list.
      style={[
        {
          scrollPaddingTop: StyleSheet.flatten(contentContainerStyle)?.paddingTop,
          scrollPaddingBottom: covered,
        } as ViewStyle,
        style,
      ]}
      contentContainerStyle={[contentContainerStyle, { paddingBottom: covered }]}
      {...props}
    />
  );
}

export function keyboardHeight(): number {
  return 0;
}
