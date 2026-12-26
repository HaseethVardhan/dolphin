import { DOT_SIZES, drawDolphin, gridOf, heightOf, REST, SOLID } from '@/components/dolphin/body';

const DOT = 1.2;
const DOTS = drawDolphin(REST, [], DOT);

/** Dolphin as a mark beside words. It is drawn once, so moving it costs nothing. */
export function SmallDolphin({ width, className }: { width: number; className?: string }) {
  const { columns, rows } = gridOf(DOT);

  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={heightOf(width, DOT)}
      viewBox={`0 0 ${columns} ${rows}`}
      width={width}>
      {DOT_SIZES.map((size, index) => (
        <path
          key={size}
          d={DOTS[index]}
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth={size * SOLID}
        />
      ))}
    </svg>
  );
}
