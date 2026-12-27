import { useSyncExternalStore } from 'react';

import { BUBBLE, BUBBLE_PLACE } from '@/components/chat/rise';
import { Painting } from '@/components/landing/painting';
import { Playback } from '@/components/landing/playback';
import { FINISHED_TASKS } from '@/components/landing/tasks';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { readFirstTask } from '@/lib/first-task';

const neverChanges = () => () => {};

/** Shown beside the form when there is room for both: the visitor's own task, or one that is finished. */
export function AuthArt() {
  // The page is rendered to HTML first, where nobody has typed anything.
  const firstTask = useSyncExternalStore(neverChanges, readFirstTask, () => null);

  return (
    <div
      // Nobody who signs in has asked for an example. Their own task is worth hearing.
      aria-hidden={!firstTask}
      className="relative isolate m-3 ml-0 hidden flex-[1.15] items-end justify-center overflow-clip rounded-[28px] bg-muted p-10 lg:flex">
      <div aria-hidden="true" className="absolute inset-0 -z-10">
        <Painting name="pourville" sizes="110vh" className="object-[64%_50%]" />
        <div className="absolute inset-0 dark:bg-black/25" />
      </div>
      {firstTask === null ? null : (
        <Appear className="w-full max-w-[500px] rounded-[20px] bg-card shadow-float">
          {firstTask ? (
            <div className="flex flex-col gap-4 p-5">
              <div className={cn(BUBBLE_PLACE, BUBBLE, 'px-3.5 py-2')}>
                <Text variant="message" numberOfLines={6}>
                  {firstTask}
                </Text>
              </div>
              <p className="text-[14px]/[20px] text-soft-foreground">
                Your task is waiting in the message box. Sign in, then press send.
              </p>
            </div>
          ) : (
            <Playback task={FINISHED_TASKS[0]} />
          )}
        </Appear>
      )}
    </div>
  );
}
