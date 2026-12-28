import { SITE_URL } from '@/lib/site';
import { watchSilence } from '@/lib/time-limit';

export interface AppUpdateManifest {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  forceUpdate: boolean;
  notes?: string;
}

export type AppUpdateCheckResult =
  | { status: 'available'; currentVersionCode: number; latest: AppUpdateManifest }
  | { status: 'up-to-date'; currentVersionCode: number; latest: AppUpdateManifest }
  | { status: 'unconfigured' }
  | { status: 'error'; message: string };

const CHECK_TIMEOUT_MS = 10_000;
const DEFAULT_UPDATE_URL = 'https://usedolphin.app/app/version.json';

/** Returns the manifest URL from EXPO_PUBLIC_UPDATE_URL, `<EXPO_PUBLIC_SITE_URL>/app/version.json`, or the default production URL. */
export function resolveUpdateUrl(
  configuredUrl = process.env.EXPO_PUBLIC_UPDATE_URL,
  siteUrl = SITE_URL,
): string {
  const explicit = (configuredUrl ?? '').trim();
  if (explicit) return explicit;
  const site = (siteUrl ?? '').trim().replace(/\/+$/, '');
  if (site && isSafeDownloadUrl(site)) return `${site}/app/version.json`;
  return DEFAULT_UPDATE_URL;
}

function isSafeDownloadUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Validates raw JSON from version.json. Returns null if required fields are missing or invalid. */
export function parseUpdateManifest(raw: unknown): AppUpdateManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;

  const versionCode = data.versionCode;
  if (typeof versionCode !== 'number' || !Number.isInteger(versionCode) || versionCode < 1) {
    return null;
  }

  const versionName = typeof data.versionName === 'string' ? data.versionName.trim() : '';
  if (!versionName) return null;

  const apkUrl = typeof data.apkUrl === 'string' ? data.apkUrl.trim() : '';
  if (!isSafeDownloadUrl(apkUrl)) return null;

  const forceUpdate = typeof data.forceUpdate === 'boolean' ? data.forceUpdate : false;
  const notes = typeof data.notes === 'string' && data.notes.trim() ? data.notes.trim() : undefined;

  return { versionCode, versionName, apkUrl, forceUpdate, notes };
}

/** Parses an Android native build version (versionCode) string into a positive integer. */
export function parseVersionCode(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
}

export function isUpdateAvailable(currentVersionCode: number, latest: AppUpdateManifest): boolean {
  return latest.versionCode > currentVersionCode;
}

export async function checkForAppUpdate(options: {
  currentVersionCode: number | null;
  url?: string;
  fetchImpl?: typeof fetch;
}): Promise<AppUpdateCheckResult> {
  const url = options.url ?? resolveUpdateUrl();
  if (!url || !isSafeDownloadUrl(url)) {
    return { status: 'unconfigured' };
  }
  if (options.currentVersionCode === null) {
    return { status: 'error', message: 'Could not read the installed app version.' };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const watch = watchSilence(undefined, CHECK_TIMEOUT_MS);
  try {
    const separator = url.includes('?') ? '&' : '?';
    const response = await fetchImpl(`${url}${separator}t=${Date.now()}`, {
      method: 'GET',
      signal: watch.signal,
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) {
      return { status: 'error', message: `Update check failed (${response.status}).` };
    }
    const manifest = parseUpdateManifest(await response.json());
    if (!manifest) {
      return { status: 'error', message: 'Update manifest is invalid.' };
    }
    return {
      status: isUpdateAvailable(options.currentVersionCode, manifest) ? 'available' : 'up-to-date',
      currentVersionCode: options.currentVersionCode,
      latest: manifest,
    };
  } catch {
    return { status: 'error', message: 'Could not check for updates right now.' };
  } finally {
    watch.end();
  }
}
