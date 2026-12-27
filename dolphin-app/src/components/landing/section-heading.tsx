import type { ReactNode } from 'react';

import { cn } from '@/components/ui/styles';

interface SectionHeadingProps {
  /** Each is a line of its own. */
  lines: string[];
  children?: ReactNode;
  className?: string;
}

export function SectionHeading({ lines, children, className }: SectionHeadingProps) {
  return (
    <div className={cn('reveal', className)}>
      <h2 className="text-[clamp(2.375rem,4.6vw,4rem)]/[1.05]">
        {lines.map((line) => (
          <span key={line} className="block lg:whitespace-nowrap">
            {line}
          </span>
        ))}
      </h2>
      {children ? (
        <p className="mt-6 max-w-[29rem] text-pretty text-[18px]/[28px] text-soft-foreground">{children}</p>
      ) : null}
    </div>
  );
}
