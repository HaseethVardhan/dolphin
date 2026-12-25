import Head from 'expo-router/head';

/** Keeps the title right while moving between pages. `generateMetadata` sets the first one. */
export function PageTitle({ children }: { children: string }) {
  return (
    <Head>
      <title>{children}</title>
    </Head>
  );
}
