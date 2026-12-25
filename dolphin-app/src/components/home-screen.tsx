import { Redirect } from 'expo-router';

/** The apps open on the chat. Only the web has a landing page, in `home-screen.web.tsx`. */
export function HomeScreen() {
  return <Redirect href="/chat" />;
}
