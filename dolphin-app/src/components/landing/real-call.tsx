const MODELS = [
  { does: 'Hears', name: 'Saaras' },
  { does: 'Thinks', name: 'Sarvam 105B' },
  { does: 'Speaks', name: 'Bulbul' },
];

/** The demo: one uncut call in the app. Its words are captioned in the picture. */
export function RealCall() {
  return (
    <section id="call" className="scroll-mt-28 pb-20 sm:pb-32">
      <div className="reveal mx-auto grid w-full max-w-6xl gap-x-16 gap-y-5 px-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:items-end">
        <h2 className="text-[36px]/[40px] sm:text-[56px]/[60px]">
          Or just call it. <span className="block">Talk the way you talk.</span>
        </h2>
        <p className="text-[18px]/[28px] text-soft-foreground">
          A real call, uncut. Asked in Hinglish, and the wish for Mummy is in the chat in Marathi
          before the call ends.
        </p>
      </div>
      <figure className="mx-auto mt-10 max-w-[1440px] px-2 sm:mt-14 sm:px-3">
        <video
          controls
          playsInline
          preload="none"
          poster="/demo.jpg"
          width={1920}
          height={1080}
          aria-label="A 15-second call with Dolphin, with captions"
          className="aspect-video w-full rounded-[22px] bg-[#171614] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground sm:rounded-[28px]">
          <source src="/demo.mp4" type="video/mp4" />
        </video>
        <figcaption className="mx-auto mt-5 flex max-w-6xl flex-wrap gap-x-7 gap-y-1 px-3 text-[14px]/[22px] text-soft-foreground sm:px-5">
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
