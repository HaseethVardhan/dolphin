import { type IconName, PATHS, SOLID } from '@/components/ui/icon-paths';
import { cn } from '@/components/ui/styles';

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
}

/** Takes its colour from CSS, so it is right in the HTML before any script runs. */
export function Icon({ name, size = 16, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={cn('shrink-0', className)}
      fill="none"
      height={size}
      viewBox="0 0 16 16"
      width={size}>
      <path
        d={PATHS[name]}
        fill={SOLID.has(name) ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.5}
      />
    </svg>
  );
}
