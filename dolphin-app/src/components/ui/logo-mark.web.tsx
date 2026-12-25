/** The web version of `logo-mark.tsx`, coloured by CSS. */
export function LogoMark() {
  return (
    <svg aria-hidden="true" className="size-7 shrink-0" fill="none" viewBox="0 0 32 32">
      <rect className="fill-primary" width="32" height="32" rx="8" />
      <path
        className="stroke-primary-foreground"
        d="M9 20.5C10.2 11 21.8 11 23 20.5"
        strokeLinecap="round"
        strokeWidth="2"
      />
      <circle className="fill-primary-foreground" cx="9" cy="20.5" r="2.75" />
    </svg>
  );
}
