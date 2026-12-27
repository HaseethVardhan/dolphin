/** The web version of `logo-mark.tsx`, coloured by CSS. */
export function LogoMark() {
  return (
    <svg aria-hidden="true" className="size-7 shrink-0" fill="none" viewBox="0 0 32 32">
      <rect className="fill-primary" width="32" height="32" rx="8" />
      <g className="fill-primary-foreground">
        <circle cx="9" cy="11" r="3" />
        <circle cx="10" cy="20" r="4" />
        <path d="M14 6H16A10 10 0 0 1 16 26C19 19 18 12 14 6Z" />
      </g>
    </svg>
  );
}
