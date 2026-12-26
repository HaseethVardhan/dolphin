import { memo } from 'react';
import { Platform, View, type ViewStyle } from 'react-native';
import { useCSSVariable } from 'uniwind';

interface FadeProps {
  /** The side where the page's colour covers everything. */
  to: 'top' | 'bottom';
  /** How much of it is covered in full, in percent. */
  solid?: number;
  className?: string;
  style?: ViewStyle;
}

/** Lets what scrolls behind it go out softly at the edge of the screen. */
export const Fade = memo(function Fade({ to, solid = 30, className, style }: FadeProps) {
  const background = String(useCSSVariable('--color-background'));
  const [full, none] =
    Platform.OS === 'web'
      ? ['var(--color-background)', 'transparent']
      : [background, `${background}00`];
  const direction = to === 'top' ? 'to bottom' : 'to top';

  return (
    <View
      className={className}
      pointerEvents="none"
      style={[{ backgroundImage: `linear-gradient(${direction}, ${full} ${solid}%, ${none})` }, style]}
    />
  );
});
