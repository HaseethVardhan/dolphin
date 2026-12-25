import type { Metadata } from 'expo-router/server';

import { Plans, SectionScreen } from '@/components/shell/section-screen';

export function generateMetadata(): Metadata {
  return { title: 'Tasks · Dolphin', robots: { index: false } };
}

export default function TasksScreen() {
  return (
    <SectionScreen title="Tasks" intro="Jobs Dolphin works on while you do something else.">
      <Plans
        note="For now, Dolphin does one thing at a time, in the chat."
        plans={[
          {
            icon: 'chat',
            title: 'Hand over a job and keep chatting',
            detail: 'Several can run at once. Each one tells you when it is done.',
          },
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
