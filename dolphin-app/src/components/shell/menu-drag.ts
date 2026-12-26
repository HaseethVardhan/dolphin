import { createContext } from 'react';
import type { usePanGesture } from 'react-native-gesture-handler';

/** The drag that opens the menu. What scrolls sideways itself makes it wait. */
export const MenuDragContext = createContext<ReturnType<typeof usePanGesture> | null>(null);
