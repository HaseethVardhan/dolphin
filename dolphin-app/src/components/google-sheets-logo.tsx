import Svg, { Path } from 'react-native-svg';

export function GoogleSheetsLogo() {
  return (
    <Svg aria-hidden width={15} height={20} viewBox="0 0 18 24">
      <Path fill="#0f9d58" d="M12 0H2C.9 0 0 .9 0 2v20c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6l-6-6Z" />
      <Path fill="#87ceac" d="M12 0v6h6l-6-6Z" />
      <Path fill="#fff" d="M4 11h10v8H4v-8Zm1.5 1.5v2h2.75v-2H5.5Zm4.25 0v2h2.75v-2H9.75Zm-4.25 3.25v1.75h2.75v-1.75H5.5Zm4.25 0v1.75h2.75v-1.75H9.75Z" />
    </Svg>
  );
}
