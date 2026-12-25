import { Platform } from 'react-native';

export interface UserProfile {
  id: string;
  email: string | null;
  createdAt: string;
  updatedAt: string;
}

function getDefaultDevApiUrl(): string {
  return Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';
}

export const apiBaseUrl =
  (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '') ||
  (__DEV__ ? getDefaultDevApiUrl() : '');

export async function syncUserProfile(accessToken: string): Promise<UserProfile> {
  if (!apiBaseUrl) {
    throw new Error(
      'Missing API URL configuration. Set EXPO_PUBLIC_API_URL in dolphin-app/.env.',
    );
  }

  const response = await fetch(`${apiBaseUrl}/auth/me`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const detail = body ? ` - ${body}` : '';
    throw new Error(`Failed to sync user profile (${response.status})${detail}`);
  }

  return (await response.json()) as UserProfile;
}
