import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { withUniwind } from 'uniwind';

import { DOT_SIZES, drawDolphin, gridOf, heightOf, REST, SOLID } from '@/components/dolphin/body';

const DOT = 1.2;
const DOTS = drawDolphin(REST, [], DOT);

function Shape({ width, color }: { width: number; color?: ColorValue }) {
  const { columns, rows } = gridOf(DOT);

  return (
    <Svg
      aria-hidden
      width={width}
      height={heightOf(width, DOT)}
      viewBox={`0 0 ${columns} ${rows}`}
      fill="none">
      {DOT_SIZES.map((size, index) => (
        <Path
          key={size}
          d={DOTS[index]}
          stroke={color}
          strokeLinecap="round"
          strokeWidth={size * SOLID}
        />
      ))}
    </Svg>
  );
}

/** Dolphin as a mark beside words. It is drawn once, so moving it costs nothing. */
export const SmallDolphin = withUniwind(Shape, {
  color: { fromClassName: 'className', styleProperty: 'color' },
});
