import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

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
  ...props
}: DockedScrollViewProps) {
  return (
    <ScrollView
      contentContainerStyle={[contentContainerStyle, { paddingBottom: endSpace + dock.height }]}
      {...props}
    />
  );
}

export function keyboardHeight(): number {
  return 0;
}
