import Svg, { Path } from 'react-native-svg';

export function GoogleDocsLogo() {
  return (
    <Svg aria-hidden width={15} height={20} viewBox="0 0 18 24">
      <Path fill="#4285f4" d="M12 0H2C.9 0 0 .9 0 2v20c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6l-6-6Z" />
      <Path fill="#a1c2fa" d="M12 0v6h6l-6-6Z" />
      <Path fill="#fff" d="M4 11h10v1.5H4V11Zm0 3.5h10V16H4v-1.5Zm0 3.5h7v1.5H4V18Z" />
    </Svg>
  );
}
