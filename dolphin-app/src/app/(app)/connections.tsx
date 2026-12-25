import type { Metadata } from 'expo-router/server';

import { Plans, SectionScreen } from '@/components/shell/section-screen';

export function generateMetadata(): Metadata {
  return { title: 'Connections · Dolphin', robots: { index: false } };
}

export default function ConnectionsScreen() {
  return (
    <SectionScreen title="Connections" intro="The apps Dolphin can use for you.">
      <Plans
        note="Dolphin is not connected to any of your apps. When it can be, it will ask before it sends anything."
        plans={[
          {
            icon: 'calendar',
            title: 'Google Calendar',
            detail: 'Check your day, find free time, add or move events.',
          },
          {
            icon: 'mail',
            title: 'Gmail',
            detail: 'Find threads and draft replies. You approve before anything is sent.',
          },
          {
            icon: 'arrowOut',
            title: 'Web search',
            detail: 'Look up what is true today, with links to the sources.',
          },
          {
            icon: 'plug',
            title: 'Your own tools',
            detail: 'Add any MCP server. Dolphin asks before it uses a new tool.',
          },
        ]}
      />
    </SectionScreen>
  );
}
