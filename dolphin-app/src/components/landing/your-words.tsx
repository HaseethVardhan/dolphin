import { useCallback, useEffect, useRef } from 'react';

import { VoiceBars } from '@/components/call/voice-bars';
import { Dome } from '@/components/landing/dome';
import { SectionHeading } from '@/components/landing/section-heading';
import { useScene } from '@/components/landing/use-scene';
import { useVoice } from '@/components/landing/use-voice';
import { Icon } from '@/components/ui/icon';
import { VOICES } from '@/lib/call/voices';

export function YourWords() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { playing, toggle, levelAt } = useVoice();
  const runningRef = useScene(canvasRef, Dome, { stillAt: 1 });

  const getLevel = useCallback(() => levelAt(0), [levelAt]);

  useEffect(() => {
    const running = runningRef.current;
    if (!running) return;
    running.scene.levelAt = levelAt;
    running.show();
  }, [runningRef, levelAt]);

  return (
    <section
      id="words"
      className="mx-auto grid w-full max-w-6xl grid-cols-1 scroll-mt-16 items-end gap-x-8 px-5 pb-24 pt-24 sm:pt-36 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:pb-36">
      <div className="lg:pb-4">
        <SectionHeading lines={['Call it. Talk', 'the way you talk.']}>
          Ten Indian languages, English, and the mix that you really speak. Cut in when you like, or
          change language halfway.
        </SectionHeading>
        <h3 className="mt-10 text-[14px]/[20px] text-soft-foreground lg:mt-14">Hear its six voices</h3>
        <ul className="mt-3 grid grid-cols-2 gap-x-6 border-t sm:gap-x-8 border-border">
          {VOICES.map(({ id, name, about }) => (
            <li key={id} className="border-b border-border">
              <button
                type="button"
                aria-label={`${playing === id ? 'Stop' : 'Hear'} ${name}. ${about}`}
                onClick={() => toggle(id)}
                className="key group flex h-16 w-full cursor-pointer items-center gap-2.5 text-left sm:gap-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground">
                <span
                  data-playing={playing === id}
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-foreground transition-colors duration-150 group-hover:bg-accent data-[playing=true]:bg-primary data-[playing=true]:text-primary-foreground">
                  {playing === id ? (
                    <VoiceBars getLevel={getLevel} className="bg-primary-foreground" />
                  ) : (
                    <Icon name="play" size={12} />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">{name}</span>
                  <span className="block truncate text-[13px]/[18px] sm:text-[14px] text-soft-foreground">{about}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div
        role="img"
        aria-label="Dolphin, under arches made of the names of the languages it speaks"
        className="relative -mx-5 mt-14 h-[360px] sm:h-[560px] lg:-mr-[max(1.25rem,calc((100vw-72rem)/2))] lg:ml-0 lg:mt-0 lg:h-[660px]">
        <canvas ref={canvasRef} className="dome absolute inset-0 size-full" />
      </div>
    </section>
  );
}
