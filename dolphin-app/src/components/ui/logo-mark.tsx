import type { ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { withUniwind } from 'uniwind';

interface MarkProps {
  color?: ColorValue;
  inkColor?: ColorValue;
}

/** A call that grows until it meets its answer, a D. On its side it is a smile, :D */
function Mark({ color, inkColor }: MarkProps) {
  return (
    <Svg aria-hidden width={28} height={28} viewBox="0 0 32 32" fill="none">
      <Rect width={32} height={32} rx={8} fill={color} />
      <Circle cx={9} cy={11} r={3} fill={inkColor} />
      <Circle cx={10} cy={20} r={4} fill={inkColor} />
      <Path d="M14 6H16A10 10 0 0 1 16 26C19 19 18 12 14 6Z" fill={inkColor} />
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
