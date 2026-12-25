import { Painting } from '@/components/landing/painting';
import { SampleChat } from '@/components/landing/sample-chat';

/** Shown beside the form when there is room for both. */
export function AuthArt() {
  return (
    <div className="relative isolate m-3 ml-0 hidden flex-[1.15] items-end justify-center overflow-clip rounded-[28px] p-10 lg:flex">
      <div aria-hidden="true" className="absolute inset-0 -z-10">
        <Painting name="pourville" isFirst sizes="110vh" className="object-[64%_50%]" />
        <div className="absolute inset-0 dark:bg-black/25" />
      </div>
      <div className="w-full max-w-[440px]">
        <SampleChat />
      </div>
    </div>
  );
}
