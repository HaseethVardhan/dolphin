import type { ReactNode } from 'react';
import { View } from 'react-native';

import { GitHubLogo } from '@/components/github-logo';
import { GmailLogo } from '@/components/gmail-logo';
import { GoogleCalendarLogo } from '@/components/google-calendar-logo';
import { GoogleDocsLogo } from '@/components/google-docs-logo';
import { GoogleDriveLogo } from '@/components/google-drive-logo';
import { GoogleMapsLogo } from '@/components/google-maps-logo';
import { GoogleSheetsLogo } from '@/components/google-sheets-logo';
import { LinkedInLogo } from '@/components/linkedin-logo';
import { cn } from '@/components/ui/styles';
import type { ConnectorId } from '@/lib/connectors/api';

const LOGOS: Record<ConnectorId, ReactNode> = {
  gmail: <GmailLogo />,
  google_calendar: <GoogleCalendarLogo />,
  google_drive: <GoogleDriveLogo />,
  google_docs: <GoogleDocsLogo />,
  google_sheets: <GoogleSheetsLogo />,
  google_maps: <GoogleMapsLogo />,
  github: <GitHubLogo />,
  linkedin: <LinkedInLogo />,
};

/** The mark of an app that Dolphin can use. */
export function AppTile({ app }: { app: ConnectorId }) {
  return <Tile>{LOGOS[app]}</Tile>;
}

export function Tile({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <View
      className={cn(
        'size-9 items-center justify-center rounded-[10px] border border-border bg-background',
        className,
      )}>
      {children}
    </View>
  );
}
