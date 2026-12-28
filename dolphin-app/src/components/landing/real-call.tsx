import { SectionHeading } from '@/components/landing/section-heading';

const MODELS = [
  { does: 'Hears', name: 'Saaras' },
  { does: 'Thinks', name: 'Sarvam 105B' },
  { does: 'Speaks', name: 'Bulbul' },
];

/** The demo: one uncut call in the app. Its words are captioned in the picture. */
export function RealCall() {
  return (
    <section className="mx-auto w-full max-w-6xl px-5 pb-24 lg:pb-36">
      <SectionHeading lines={['One real call, uncut.']}>
        Asked in Hinglish, and the wish for Mummy is in the chat in Marathi before the call ends.
      </SectionHeading>
      <figure className="mt-10 sm:mt-14">
        <video
          controls
          playsInline
          preload="none"
          poster="/demo.webp"
          width={1920}
          height={1080}
          aria-label="A 15-second call with Dolphin, with captions"
          className="aspect-video w-full rounded-[22px] bg-[#171614] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground sm:rounded-[28px]">
          <source src="/demo.mp4" type="video/mp4" />
        </video>
        <figcaption className="mt-5 flex flex-wrap gap-x-7 gap-y-1 text-[14px]/[22px] text-soft-foreground">
          {MODELS.map(({ does, name }) => (
            <span key={name}>
              {does} <span className="font-medium text-foreground">{name}</span>
            </span>
          ))}
          <span>Three models by Sarvam AI. The caller is a Bulbul voice too.</span>
        </figcaption>
      </figure>
    </section>
  );
}
