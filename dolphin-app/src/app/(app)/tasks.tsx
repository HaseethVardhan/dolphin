import type { Metadata } from 'expo-router/server';

import { Plans, SectionScreen } from '@/components/shell/section-screen';

export function generateMetadata(): Metadata {
  return { title: 'Tasks · Dolphin', robots: { index: false } };
}

export default function TasksScreen() {
  return (
    <SectionScreen title="Tasks" intro="Jobs Dolphin works on while you do something else.">
      <Plans
        note="You can already hand over a job in the chat and go on chatting. The answer comes there too."
        plans={[
          {
            icon: 'clock',
            title: 'Pick a time',
            detail: 'Every morning at 8, once on Friday, or when something happens.',
          },
          {
            icon: 'pause',
            title: 'Stay in charge',
            detail: 'See what is running, waiting and done. Pause or change any of it.',
          },
        ]}
      />
    </SectionScreen>
  );
}
