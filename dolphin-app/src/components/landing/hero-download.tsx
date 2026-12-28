import { useEffect, useState } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/components/ui/styles';
import { downloadInfoFromManifest } from '@/lib/app-download';

import versionManifest from '../../../public/app/version.json';

const INITIAL_DOWNLOAD = downloadInfoFromManifest(versionManifest);

/** Minimal monochrome Android head mark sized to match the hero pills. */
function AndroidMark() {
  return (
    <svg
      aria-hidden="true"
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="currentColor"
      className="shrink-0">
      <path d="M17.6 9.48 19.44 6.3a.5.5 0 0 0-.87-.5l-1.87 3.24a11.4 11.4 0 0 0-9.4 0L5.43 5.8a.5.5 0 0 0-.87.5L6.4 9.48A10.7 10.7 0 0 0 1 18.5h22a10.7 10.7 0 0 0-5.4-9.02ZM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5Zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5Z" />
    </svg>
  );
}

/** Direct Android APK link backed by `/app/version.json`, the same manifest used by the in-app updater. */
export function HeroDownload({ className }: { className?: string }) {
  const [download, setDownload] = useState(INITIAL_DOWNLOAD);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/app/version.json', {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((raw) => {
        const next = downloadInfoFromManifest(raw);
        if (next) setDownload((current) => (current?.apkUrl === next.apkUrl ? current : next));
      })
      .catch(() => {
        // Keep the bundled manifest link if the refresh fails or is cancelled.
      });
    return () => controller.abort();
  }, []);

  if (!download) return null;

  return (
    <a
      href={download.apkUrl}
      rel="noopener noreferrer"
      aria-label={`Download Dolphin ${download.versionLabel} for Android (APK)`}
      className={cn(
        'app-pill group inline-flex h-10 w-fit max-w-full items-center gap-2 rounded-full border border-border bg-card/80 px-4 text-[14px]/[18px] text-foreground shadow-thumb backdrop-blur-sm hover:border-border-strong hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
        className,
      )}>
      <AndroidMark />
      <span className="font-medium whitespace-nowrap">Download for Android</span>
      {download.versionLabel ? (
        <>
          <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border-strong" />
          <span className="tabular-nums text-[13px]/[16px] text-soft-foreground">
            {download.versionLabel}
          </span>
        </>
      ) : null}
      <Icon
        name="arrowDown"
        size={14}
        className="text-soft-foreground transition-transform duration-150 group-hover:translate-y-0.5 group-hover:text-foreground"
      />
    </a>
  );
}
