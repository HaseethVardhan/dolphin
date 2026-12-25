import type { Href } from 'expo-router';

import { PageLink } from '@/components/landing/page-link';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/components/ui/styles';

const VARIANTS = {
  primary: {
    box: 'bg-primary text-primary-foreground shadow-key hover:bg-primary-hover',
    icon: 'text-primary-foreground',
  },
  ghost: {
    box: 'text-soft-foreground hover:bg-accent hover:text-foreground',
    icon: 'text-soft-foreground',
  },
  // For the paintings, where the page's own colours would not stand out.
  light: {
    box: 'bg-white text-[#292925] shadow-key-soft hover:bg-[#f3f1ec]',
    icon: 'text-[#292925]',
  },
};

const SIZES = {
  md: 'h-9 px-3.5 text-[14px]',
  lg: 'h-12 rounded-xl px-5 text-[16px]',
};

interface ButtonLinkProps {
  href: Href;
  children: string;
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  hasArrow?: boolean;
  className?: string;
}

export function ButtonLink({
  href,
  children,
  variant = 'primary',
  size = 'md',
  hasArrow = false,
  className,
}: ButtonLinkProps) {
  const { box, icon } = VARIANTS[variant];

  return (
    <PageLink
      href={href}
      className={cn(
        'key inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current',
        SIZES[size],
        box,
        className,
      )}>
      {children}
      {hasArrow ? <Icon name="arrowRight" className={icon} /> : null}
    </PageLink>
  );
}
