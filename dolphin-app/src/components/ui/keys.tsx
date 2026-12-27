import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

/** A shortcut, as it is written on the keys. */
export function Keys({ children, className }: { children: string; className?: string }) {
  return (
    <Text
      aria-hidden
      variant="note"
      tone="muted"
      className={cn('rounded-md border border-border px-1.5 leading-[18px] tabular-nums', className)}>
      {children}
    </Text>
  );
}
