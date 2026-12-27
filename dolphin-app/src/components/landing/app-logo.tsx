import type { ComponentType } from 'react';

import { GitHubLogo } from '@/components/github-logo';
import { GmailLogo } from '@/components/gmail-logo';
import { GoogleCalendarLogo } from '@/components/google-calendar-logo';
import { GoogleDocsLogo } from '@/components/google-docs-logo';
import { GoogleDriveLogo } from '@/components/google-drive-logo';
import { GoogleSheetsLogo } from '@/components/google-sheets-logo';
import type { AppName } from '@/components/landing/examples';
import { LinkedInLogo } from '@/components/linkedin-logo';

/** The apps that Dolphin works in. */
export const APP_LOGOS: Record<AppName, ComponentType> = {
  Gmail: GmailLogo,
  Calendar: GoogleCalendarLogo,
  Drive: GoogleDriveLogo,
  Docs: GoogleDocsLogo,
  Sheets: GoogleSheetsLogo,
  GitHub: GitHubLogo,
  LinkedIn: LinkedInLogo,
};

/** All of them in a box of the same size, so that what is beside them lines up. */
export function AppLogo({ app }: { app: AppName }) {
  const Logo = APP_LOGOS[app];
  return (
    <span aria-hidden="true" data-app={app} className="flex w-5 shrink-0 items-center justify-center">
      <Logo />
    </span>
  );
}
