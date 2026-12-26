import Constants from 'expo-constants';
import { Platform } from 'react-native';

export interface UserProfile {
  id: string;
  email: string | null;
  timezone?: string;
  createdAt: string;
  updatedAt: string;
}

export function getDeviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

const LOCALHOST = /\/\/localhost(?=[:/]|$)/;

function devServerHost(): string | undefined {
  if (Platform.OS === 'web') {
    // There is no window while a page is rendered to HTML.
    return typeof window === 'undefined' ? undefined : window.location.hostname;
  }
  return Constants.expoConfig?.hostUri?.split(':')[0];
}

function resolveApiBaseUrl(): string {
  const configuredUrl = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
  if (!__DEV__) {
    return configuredUrl;
  }
  return (configuredUrl || 'http://localhost:3000').replace(
    LOCALHOST,
    `//${devServerHost() ?? 'localhost'}`,
  );
}

export const apiBaseUrl = resolveApiBaseUrl();

export async function syncUserProfile(accessToken: string): Promise<UserProfile> {
  if (!apiBaseUrl) {
    throw new Error('Missing API URL configuration. Set EXPO_PUBLIC_API_URL in dolphin-app/.env.');
  }

  const response = await fetch(`${apiBaseUrl}/auth/me`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'x-timezone': getDeviceTimezone(),
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const detail = body ? ` - ${body}` : '';
    throw new Error(`Failed to sync user profile (${response.status})${detail}`);
  }

  return (await response.json()) as UserProfile;
}
