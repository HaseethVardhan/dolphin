import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { withUniwind } from 'uniwind';

import { type IconName, PATHS, SOLID } from '@/components/ui/icon-paths';

interface GlyphProps {
  name: IconName;
  size?: number;
  color?: ColorValue;
}

function Glyph({ name, size = 16, color }: GlyphProps) {
  return (
    <Svg aria-hidden width={size} height={size} viewBox="0 0 16 16" fill="none">
      <Path
        d={PATHS[name]}
        fill={SOLID.has(name) ? color : 'none'}
        stroke={color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.5}
      />
    </Svg>
  );
}

export const Icon = withUniwind(Glyph, {
  color: { fromClassName: 'className', styleProperty: 'color' },
});
