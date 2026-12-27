import Svg, { Circle, Path } from 'react-native-svg';

export function GoogleMapsLogo() {
  return (
    <Svg aria-hidden width={18} height={18} viewBox="0 0 24 24">
      <Path
        fill="#34a853"
        d="M12 2C7.58 2 4 5.58 4 10c0 5.25 7.2 11.4 7.5 11.65a.78.78 0 0 0 1 0C12.8 21.4 20 15.25 20 10c0-4.42-3.58-8-8-8Z"
      />
      <Path fill="#4285f4" d="M12 2a8 8 0 0 0-8 8c0 1.94.69 3.72 1.84 5.1L12 10Z" />
      <Path fill="#ea4335" d="M12 2v8l6.16 5.1A7.96 7.96 0 0 0 20 10a8 8 0 0 0-8-8Z" />
      <Path fill="#fbbc04" d="M5.84 15.1A31 31 0 0 0 12 21.65V10Z" />
      <Circle cx={12} cy={10} r={3.2} fill="#fff" />
    </Svg>
  );
}
