import type { Ref } from 'react';
import { Text as NativeText, type TextInstance, type TextProps as NativeTextProps } from 'react-native';

import { cn } from '@/components/ui/styles';

const VARIANTS = {
  displayLarge: 'text-[44px] leading-[48px] font-medium tracking-[-1.7px]',
  display: 'text-[32px] leading-[36px] font-medium tracking-[-1.1px]',
  heading: 'text-[19px] leading-[26px] font-medium tracking-[-0.3px]',
  subheading: 'text-[16px] leading-[24px] font-semibold',
  wordmark: 'text-[16px] leading-[24px] font-medium tracking-[-0.4px]',
  title: 'text-[15px] leading-[22px] font-medium',
  body: 'text-[16px] leading-[25px]',
  message: 'text-[16px] leading-[22px]',
  label: 'text-[14px] leading-[20px] font-medium',
  small: 'text-[14px] leading-[20px]',
  status: 'text-[13px] leading-[20px] font-medium',
  note: 'text-[13px] leading-[20px]',
  initial: 'text-[11px] leading-[16px] font-semibold',
  code: 'text-[14px] leading-[20px]',
};

const TONES = {
  default: 'text-foreground',
  soft: 'text-soft-foreground',
  // Too light for small text on the background or muted surfaces. Use it on cards or from 24px up.
  muted: 'text-muted-foreground',
  onPrimary: 'text-primary-foreground',
  pending: 'text-pending',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
};

interface TextProps extends NativeTextProps {
  variant?: keyof typeof VARIANTS;
  tone?: keyof typeof TONES;
  /** Makes it a heading: 1 is the title of the screen, and 2 what stands under it. */
  level?: 1 | 2 | 3;
  ref?: Ref<TextInstance>;
}

export function Text({ variant = 'body', tone = 'default', level, className, ...props }: TextProps) {
  const isHeading = level !== undefined || props.accessibilityRole === 'header';

  return (
    <NativeText
      className={cn(
        variant === 'code' ? 'font-mono' : 'font-sans',
        VARIANTS[variant],
        TONES[tone],
        // One line is cut at its edges, and some letters of Kannada and Telugu reach below it.
        props.numberOfLines === 1 && 'web:-mb-[3px] web:pb-[3px]',
        className,
      )}
      {...props}
      // Without a level, browsers take every heading for the title of the page.
      {...(isHeading && { accessibilityRole: 'header' as const, 'aria-level': level ?? 2 })}
    />
  );
}
