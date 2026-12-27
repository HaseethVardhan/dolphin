import type { RefObject } from 'react';

/** Approves with the keyboard. Only browsers have one. */
export function useApproveShortcut(
  _card: RefObject<unknown>,
  _approve: () => void,
  _isEnabled: boolean,
): void {}
