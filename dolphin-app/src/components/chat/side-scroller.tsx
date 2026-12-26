import { type ReactElement, useContext, useState } from 'react';
import { ScrollView, type ScrollViewProps } from 'react-native';
import { GestureDetector, useNativeGesture } from 'react-native-gesture-handler';

import { MenuDragContext } from '@/components/shell/menu-drag';
import { cn, FOCUS_RING_INSET } from '@/components/ui/styles';

interface SideScrollerProps extends ScrollViewProps {
  label: string;
}

/** Focusable, so a keyboard can scroll content that is wider than the screen. */
export function SideScroller({ label, className, ...props }: SideScrollerProps) {
  const menuDrag = useContext(MenuDragContext);
  const [width, setWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const scroller = (
    <ScrollView
      horizontal
      aria-label={label}
      role="group"
      tabIndex={0}
      className={cn(FOCUS_RING_INSET, className)}
      onContentSizeChange={setContentWidth}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      {...props}
    />
  );

  return menuDrag ? (
    <BeforeMenu menuDrag={menuDrag} isScrollable={contentWidth > width + 1}>
      {scroller}
    </BeforeMenu>
  ) : (
    scroller
  );
}

interface BeforeMenuProps {
  menuDrag: NonNullable<React.ContextType<typeof MenuDragContext>>;
  isScrollable: boolean;
  children: ReactElement;
}

/** A finger that scrolls back in here must not open the menu. */
function BeforeMenu({ menuDrag, isScrollable, children }: BeforeMenuProps) {
  const scroll = useNativeGesture({ block: menuDrag, enabled: isScrollable });
  return <GestureDetector gesture={scroll}>{children}</GestureDetector>;
}
