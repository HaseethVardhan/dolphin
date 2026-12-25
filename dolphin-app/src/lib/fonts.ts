import { useFonts } from 'expo-font';

/** Returns true once text can be drawn, also when a font could not be loaded. */
export function useAppFonts(): boolean {
  const [isLoaded, error] = useFonts([
    {
      fontFamily: 'Instrument Sans',
      fontDefinitions: [
        {
          path: require('@expo-google-fonts/instrument-sans/400Regular/InstrumentSans_400Regular.ttf'),
          weight: 400,
        },
        {
          path: require('@expo-google-fonts/instrument-sans/400Regular_Italic/InstrumentSans_400Regular_Italic.ttf'),
          weight: 400,
          style: 'italic',
        },
        {
          path: require('@expo-google-fonts/instrument-sans/500Medium/InstrumentSans_500Medium.ttf'),
          weight: 500,
        },
        {
          path: require('@expo-google-fonts/instrument-sans/600SemiBold/InstrumentSans_600SemiBold.ttf'),
          weight: 600,
        },
      ],
    },
  ]);
  return isLoaded || error !== null;
}
