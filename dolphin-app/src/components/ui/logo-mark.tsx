import type { ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { withUniwind } from 'uniwind';

interface MarkProps {
  color?: ColorValue;
  inkColor?: ColorValue;
}

/** One leap, from where a request is asked to where it lands. */
function Mark({ color, inkColor }: MarkProps) {
  return (
    <Svg aria-hidden width={28} height={28} viewBox="0 0 32 32" fill="none">
      <Rect width={32} height={32} rx={8} fill={color} />
      <Path
        d="M9 20.5C10.2 11 21.8 11 23 20.5"
        stroke={inkColor}
        strokeLinecap="round"
        strokeWidth={2}
      />
      <Circle cx={9} cy={20.5} r={2.75} fill={inkColor} />
    </Svg>
  );
}

const StyledMark = withUniwind(Mark, {
  color: { fromClassName: 'className', styleProperty: 'color' },
  inkColor: { fromClassName: 'inkClassName', styleProperty: 'color' },
});

export function LogoMark() {
  return <StyledMark className="text-primary" inkClassName="text-primary-foreground" />;
}
