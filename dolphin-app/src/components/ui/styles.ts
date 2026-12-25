/** Native applies media queries it does not know, so web-only states need the `web:` prefix. */
export const FOCUS_RING =
  'web:focus-visible:outline-2 web:focus-visible:outline-offset-2 web:focus-visible:outline-foreground';

/** For controls inside a clipped container, where an outer ring would be cut off. */
export const FOCUS_RING_INSET =
  'web:focus-visible:outline-2 web:focus-visible:-outline-offset-2 web:focus-visible:outline-foreground';

export const HOVER = 'web:transition-[background-color,border-color,color] web:duration-150';

/** The box of anything that can be typed in. */
export const CONTROL =
  'border bg-card font-sans text-foreground web:outline-none web:transition-[border-color,box-shadow] web:duration-200 web:focus:ring-3';

export const CONTROL_IDLE =
  'border-border-strong focus:border-control web:hover:border-control web:focus:ring-foreground/10';

export const CONTROL_INVALID = 'border-destructive web:focus:ring-destructive/15';

export function cn(...classNames: (string | false | null | undefined)[]): string {
  return classNames.filter(Boolean).join(' ');
}
