import Svg, { Path, Rect } from 'react-native-svg';

export function GoogleCalendarLogo() {
  return (
    <Svg aria-hidden width={18} height={18} viewBox="16 16 160 160">
      <Rect x={52} y={52} width={88} height={88} fill="#fff" />
      <Path fill="#4285f4" d="M28 16h112v36H52v88H16V28c0-6.63 5.37-12 12-12" />
      <Path fill="#1967d2" d="M140 16h24c6.63 0 12 5.37 12 12v24h-36Z" />
      <Path fill="#fbbc04" d="M140 52h36v88h-36Z" />
      <Path fill="#34a853" d="M52 140h88v36H52Z" />
      <Path fill="#188038" d="M16 140h36v36H28c-6.63 0-12-5.37-12-12Z" />
      <Path fill="#ea4335" d="M140 140h36l-36 36Z" />
      <Path
        fill="none"
        stroke="#4285f4"
        strokeWidth={11}
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M70 80c3-6 18-7 20 3 1 7-4 12-12 12 9 0 14 5 13 13-1 9-16 10-21 4M106 81l10-7v42"
      />
    </Svg>
  );
}
