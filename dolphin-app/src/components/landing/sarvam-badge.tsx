import { cn } from '@/components/ui/styles';

/** Crisp vector Indian Tricolour (avoids missing flag glyphs on Windows). */
function IndiaFlag() {
  return (
    <svg
      aria-hidden="true"
      width={16}
      height={11}
      viewBox="0 0 24 16"
      className="shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/10 dark:ring-white/15">
      <rect width={24} height={5.34} y={0} fill="#FF9933" />
      <rect width={24} height={5.34} y={5.33} fill="#FFFFFF" />
      <rect width={24} height={5.34} y={10.66} fill="#138808" />
      <circle cx={12} cy={8} r={2.05} fill="none" stroke="#000080" strokeWidth={0.55} />
      <circle cx={12} cy={8} r={0.55} fill="#000080" />
    </svg>
  );
}

/** Minimal hero badge highlighting Sarvam AI (official logomark & wordmark) and Indian model pride. */
export function SarvamBadge({ className }: { className?: string }) {
  return (
    <a
      href="https://www.sarvam.ai"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Powered by Sarvam AI — built on Indian AI models"
      className={cn(
        'app-pill inline-flex h-8 w-fit max-w-full items-center gap-2 rounded-full border border-border bg-card/80 px-3 text-[13px]/[16px] text-soft-foreground shadow-thumb backdrop-blur-sm hover:border-border-strong hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
        className,
      )}>
      <span className="whitespace-nowrap">Powered by</span>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-foreground">
        <span
          aria-hidden="true"
          className="inline-block size-[15px] shrink-0 bg-current"
          style={{
            WebkitMask: 'url(/sarvam-mark.svg) center / contain no-repeat',
            mask: 'url(/sarvam-mark.svg) center / contain no-repeat',
          }}
        />
        <span
          aria-hidden="true"
          className="inline-block h-[11px] w-[69px] shrink-0 bg-current"
          style={{
            WebkitMask: 'url(/sarvam-wordmark.svg) center / contain no-repeat',
            mask: 'url(/sarvam-wordmark.svg) center / contain no-repeat',
          }}
        />
      </span>
      <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border-strong" />
      <IndiaFlag />
    </a>
  );
}
