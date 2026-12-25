import type { Metadata } from 'expo-router/server';

import { HomeScreen } from '@/components/home-screen';
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from '@/lib/site';

export function generateMetadata(): Metadata {
  return {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    openGraph: {
      type: 'website',
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      ...(SITE_URL && { url: SITE_URL, images: `${SITE_URL}/og.jpg` }),
    },
    twitter: {
      card: 'summary_large_image',
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      ...(SITE_URL && { images: `${SITE_URL}/og.jpg` }),
    },
    ...(SITE_URL && { alternates: { canonical: SITE_URL } }),
  };
}

export default HomeScreen;
