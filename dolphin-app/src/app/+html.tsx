import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

import { PREFERENCES_KEY } from '@/lib/preferences-key';

/** Before the first paint, so a chosen theme never flashes in the other one. */
const CHOSEN_THEME = `try{const t=JSON.parse(localStorage.getItem('${PREFERENCES_KEY}')).theme;if(t==='light'||t==='dark')document.documentElement.classList.add(t)}catch{}`;

const FONT = '/fonts/instrument-sans.woff2';
const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXTENDED =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF';

function fontFace(file: string, range: string, style: string, weight: string): string {
  return `@font-face{font-family:'Instrument Sans';font-style:${style};font-weight:${weight};font-display:swap;src:url(${file}) format('woff2');unicode-range:${range}}`;
}

const FONT_FACES = [
  fontFace(FONT, LATIN, 'normal', '400 600'),
  fontFace('/fonts/instrument-sans-ext.woff2', LATIN_EXTENDED, 'normal', '400 600'),
  fontFace('/fonts/instrument-sans-italic.woff2', LATIN, 'italic', '400'),
  // Only the landing page uses it. Until it is there, Georgia takes up the same room.
  "@font-face{font-family:'Newsreader Display';font-weight:400;font-display:swap;src:url(/fonts/newsreader-display.woff2) format('woff2')}",
  "@font-face{font-family:'Newsreader Fallback';src:local('Georgia');size-adjust:93%}",
].join('');

export default function RootHtml({ children }: PropsWithChildren) {
  const { headNodes, bodyNodes, htmlAttributes, bodyAttributes } = useServerDocumentContext();

  return (
    <html lang="en" suppressHydrationWarning {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
        <meta name="theme-color" content="#f8f7f4" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#171614" media="(prefers-color-scheme: dark)" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        {/* An iPhone shows notifications only of an app that is on its Home Screen, which this makes of the website. */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="preload" href={FONT} as="font" type="font/woff2" crossOrigin="anonymous" />
        <style dangerouslySetInnerHTML={{ __html: FONT_FACES }} />
        <script dangerouslySetInnerHTML={{ __html: CHOSEN_THEME }} />
        <ScrollViewStyleReset />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
