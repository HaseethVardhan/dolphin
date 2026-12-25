import type { Metadata } from 'expo-router/server';

import { Plans, SectionScreen } from '@/components/shell/section-screen';

export function generateMetadata(): Metadata {
  return { title: 'Memory · Dolphin', robots: { index: false } };
}

export default function MemoryScreen() {
  return (
    <SectionScreen title="Memory" intro="What Dolphin knows about you.">
      <Plans
        note="For now, Dolphin reads the recent part of your chat each time it answers."
        plans={[
          {
            icon: 'bookmark',
            title: 'Say things once',
            detail: 'Dolphin keeps the facts, people and preferences that matter to you.',
          },
          {
            icon: 'eye',
            title: 'See where it came from',
            detail: 'Each memory shows the message it was learned from.',
          },
          {
            icon: 'close',
            title: 'Correct or delete any of it',
            detail: 'The next reply follows the change.',
          },
        ]}
      />
    </SectionScreen>
  );
}
