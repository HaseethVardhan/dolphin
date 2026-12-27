import { useState } from 'react';

import { cn } from '@/components/ui/styles';

const VERSIONS = [
  {
    id: 'hinglish',
    lang: 'hi-Latn',
    label: 'Hinglish',
    question: 'Mummy papa ke liye health insurance compare karo, aur batao lene se pehle kya poochna hai.',
    answer: 'Sabse pehle teen cheezein poochiye: purani bimari ka waiting period, co-payment, aur room rent ki limit.',
  },
  {
    id: 'hindi',
    lang: 'hi',
    label: 'हिन्दी',
    question: 'मम्मी-पापा के लिए हेल्थ इंश्योरेंस की तुलना करो, और बताओ लेने से पहले क्या पूछना है।',
    answer: 'सबसे पहले तीन चीज़ें पूछिए: पुरानी बीमारी का वेटिंग पीरियड, को-पेमेंट, और रूम रेंट की सीमा।',
  },
  {
    id: 'marathi',
    lang: 'mr',
    label: 'मराठी',
    question: 'आई-बाबांसाठी आरोग्य विम्याची तुलना कर, आणि घेण्याआधी काय विचारायचं ते सांग.',
    answer: 'सगळ्यात आधी तीन गोष्टी विचारा: जुन्या आजाराचा वेटिंग पीरियड, को-पेमेंट, आणि रूम रेंटची मर्यादा.',
  },
  {
    id: 'english',
    lang: 'en',
    label: 'English',
    question: 'Compare health insurance for my parents, and tell me what to ask before I buy.',
    answer: 'Ask three things first: the waiting period for existing illnesses, the co-payment, and the limit on room rent.',
  },
];

/** `npm run eval:languages` in `server` checks each of them with the real models, on a call and in the chat. */
const LANGUAGES = [
  { lang: 'hi', name: 'हिन्दी', english: 'Hindi' },
  { lang: 'bn', name: 'বাংলা', english: 'Bengali' },
  { lang: 'ta', name: 'தமிழ்', english: 'Tamil' },
  { lang: 'te', name: 'తెలుగు', english: 'Telugu' },
  { lang: 'mr', name: 'मराठी', english: 'Marathi' },
  { lang: 'gu', name: 'ગુજરાતી', english: 'Gujarati' },
  { lang: 'kn', name: 'ಕನ್ನಡ', english: 'Kannada' },
  { lang: 'ml', name: 'മലയാളം', english: 'Malayalam' },
  { lang: 'pa', name: 'ਪੰਜਾਬੀ', english: 'Punjabi' },
  { lang: 'or', name: 'ଓଡ଼ିଆ', english: 'Odia' },
];

export function YourWords() {
  const [versionId, setVersionId] = useState(VERSIONS[0].id);
  const index = VERSIONS.findIndex(({ id }) => id === versionId);

  return (
    <section
      id="words"
      className="mx-auto w-full max-w-6xl scroll-mt-24 px-5 pb-20 sm:pb-32">
      <div className="reveal flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <h2 className="max-w-2xl text-[36px]/[40px] sm:text-[56px]/[60px]">
          Say it your way. <span className="block">It answers the same way.</span>
        </h2>
        <fieldset className="relative grid w-full max-w-[420px] shrink-0 grid-cols-4 rounded-full bg-muted p-1">
          <legend className="sr-only">Language of the example</legend>
          <span
            aria-hidden="true"
            className="absolute inset-y-1 left-1 rounded-full border border-border-strong bg-card shadow-thumb transition-transform duration-[420ms] ease-spring"
            style={{
              width: `calc((100% - 8px) / ${VERSIONS.length})`,
              transform: `translateX(${index * 100}%)`,
            }}
          />
          {VERSIONS.map(({ id, label, lang }) => (
            <label
              key={id}
              lang={lang}
              className={cn(
                'relative flex h-10 cursor-pointer items-center justify-center rounded-full text-[14px] font-medium transition-colors duration-200',
                'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-foreground',
                id === versionId ? 'text-foreground' : 'text-soft-foreground hover:text-foreground',
              )}>
              <input
                type="radio"
                name="language"
                className="sr-only"
                checked={id === versionId}
                onChange={() => setVersionId(id)}
              />
              {label}
            </label>
          ))}
        </fieldset>
      </div>

      {/* Every version is laid out, so the page keeps its height when one replaces another. */}
      <div className="reveal mt-12 grid border-t border-border pt-10 sm:mt-16 sm:pt-14">
        {VERSIONS.map(({ id, lang, question, answer }) => (
          <div
            key={id}
            lang={lang}
            aria-hidden={id !== versionId}
            data-hidden={id !== versionId}
            className="swap col-start-1 row-start-1 grid content-start gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-16">
            <p className="text-[28px]/[38px] font-medium tracking-[-0.025em] sm:text-[40px]/[54px]">
              {question}
            </p>
            <div className="flex gap-4 lg:pt-3">
              <svg aria-hidden="true" viewBox="0 0 28 24" fill="none" className="mt-0.5 h-6 w-7 shrink-0 text-control">
                <path d="M3 18C5 4 17 4 21 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <circle cx="3" cy="18" r="2.25" fill="currentColor" />
                <path d="m17.5 13.5 3.8 3.4 2.4-4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <p className="text-[18px]/[29px] text-soft-foreground">{answer}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="reveal mt-14 border-t border-border pt-8 sm:mt-20">
        <h3 className="font-medium">Ten Indian languages, and English. Typed or on a call.</h3>
        <ul className="mt-5 grid grid-cols-2 gap-x-6 sm:grid-cols-5">
          {LANGUAGES.map(({ lang, name, english }) => (
            <li key={lang} className="flex flex-col py-3">
              <span lang={lang} className="text-[22px]/[34px] font-medium">
                {name}
              </span>
              <span className="text-[14px]/[20px] text-soft-foreground">{english}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
