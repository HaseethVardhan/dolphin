import { parseUpdateManifest } from '@/lib/app-update';

export interface AppDownloadInfo {
  apkUrl: string;
  versionName: string;
  versionLabel: string;
}

const GITHUB_RELEASE_TAG = /\/releases\/download\/([^/]+)\//;

/** Picks the release tag from a GitHub download URL (e.g. `v4.0.0`), falling back to `versionName`. */
export function formatReleaseVersion(apkUrl: string, versionName: string): string {
  const tag = GITHUB_RELEASE_TAG.exec(apkUrl)?.[1];
  const raw = (tag ?? versionName).trim();
  if (!raw) return '';
  return raw.startsWith('v') ? raw : `v${raw}`;
}

/** Extracts validated download link metadata from a `version.json` manifest object. */
export function downloadInfoFromManifest(raw: unknown): AppDownloadInfo | null {
  const manifest = parseUpdateManifest(raw);
  if (!manifest) return null;
  return {
    apkUrl: manifest.apkUrl,
    versionName: manifest.versionName,
    versionLabel: formatReleaseVersion(manifest.apkUrl, manifest.versionName),
  };
}
