import { usePathname } from 'expo-router';
import { View } from 'react-native';

import { SectionLink } from '@/components/shell/section-link';
import { SECTIONS } from '@/components/shell/sections';
import { Icon } from '@/components/ui/icon';
import { LiquidPill } from '@/components/ui/motion';
import { cn, FOCUS_RING_INSET } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

const SIZES = {
  sm: { row: 36, mark: 14, icon: 16 },
  md: { row: 44, mark: 16, icon: 18 },
  lg: { row: 54, mark: 20, icon: 20 },
};

interface MenuListProps {
  /** `sm` for a pointer, `md` for a finger, `lg` where it has the whole screen. */
  size: keyof typeof SIZES;
  onNavigate?: () => void;
}

/** Only words, and a small mark that flows to the one that is open. */
export function MenuList({ size, onNavigate }: MenuListProps) {
  const pathname = usePathname();
  const { row, mark, icon: iconSize } = SIZES[size];
  const isLarge = size === 'lg';
  const current = Math.max(
    SECTIONS.findIndex(({ href }) => href === pathname),
    0,
  );
  const inset = (row - mark) / 2;

  return (
    <View>
      <View className="absolute inset-y-0 left-0 w-0.5">
        <LiquidPill
          index={current}
          axis="y"
          start={current * row + inset}
          end={(SECTIONS.length - 1 - current) * row + inset}>
          <View className="flex-1 rounded-full bg-foreground" />
        </LiquidPill>
      </View>
      {SECTIONS.map(({ href, label, icon }, index) => {
        const isCurrent = index === current;
        return (
          <SectionLink
            key={href}
            href={href}
            isCurrent={isCurrent}
            onNavigate={onNavigate}
            className={cn('rounded-xl', FOCUS_RING_INSET)}
            surfaceClassName={cn(
              'flex-row items-center web:transition-opacity web:duration-200 web:hover:opacity-100',
              isLarge ? 'gap-4 pl-5 pr-3' : 'gap-3 pl-3.5 pr-3',
              !isCurrent && 'opacity-85 dark:opacity-70',
            )}
            surfaceStyle={{ height: row }}>
            <Icon
              name={icon}
              size={iconSize}
              className={isCurrent ? 'text-foreground' : 'text-soft-foreground'}
            />
            <Text
              variant="label"
              tone={isCurrent ? 'default' : 'soft'}
              className={isLarge ? 'text-[24px] leading-[30px] tracking-[-0.6px]' : undefined}>
              {label}
            </Text>
          </SectionLink>
        );
      })}
    </View>
  );
}
