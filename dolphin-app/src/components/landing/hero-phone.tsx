import type { Ref } from 'react';

import { Question } from '@/components/chat/approval-card';
import { Reply } from '@/components/chat/reply';
import { BUBBLE, BUBBLE_PLACE } from '@/components/chat/rise';
import { Dolphin } from '@/components/dolphin/dolphin';
import { AppLogo } from '@/components/landing/app-logo';
import type { Example, Result } from '@/components/landing/examples';
import { useExample } from '@/components/landing/use-example';
import { Icon } from '@/components/ui/icon';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { Approval } from '@/lib/chat/types';

function ResultView({ result }: { result: Result }) {
  switch (result.kind) {
    case 'mail':
      return <p>{result.text}</p>;
    case 'event':
      return (
        <div className="flex items-center gap-3">
          <p className="flex size-14 shrink-0 flex-col items-center justify-center rounded-xl bg-muted">
            <span className="text-[12px]/[14px] text-soft-foreground">{result.month}</span>
            <span className="text-[24px]/[27px] font-medium tracking-[-0.02em]">{result.day}</span>
          </p>
          <div className="min-w-0">
            <p className="font-medium">{result.title}</p>
            <p className="text-soft-foreground">{result.note}</p>
          </div>
        </div>
      );
    case 'sheet':
      return (
        <table className="w-full tabular-nums">
          <tbody>
            {result.rows.map(([name, amount]) => (
              <tr key={name} className="border-b border-border">
                <th scope="row" className="py-[3px] text-left font-normal">
                  {name}
                </th>
                <td className="text-right">{amount}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="pt-[3px] text-left font-medium">
                Total
              </th>
              <td className="pt-[3px] text-right font-medium">{result.total}</td>
            </tr>
          </tbody>
        </table>
      );
    case 'post':
      return <p>{result.text}</p>;
    case 'pull':
      return (
        <>
          <p className="font-medium">{result.title}</p>
          <p className="text-soft-foreground">{result.branch} into main</p>
        </>
      );
  }
}

function titleOf(result: Result): string {
  switch (result.kind) {
    case 'mail':
      return `Sent to ${result.to}`;
    case 'event':
      return 'In your calendar';
    case 'sheet':
      return result.title;
    case 'post':
      return 'Posted on LinkedIn';
    case 'pull':
      return `Pull request #${result.number}`;
  }
}

const PILL = 'flex h-9 items-center justify-center rounded-full text-[14px]/[20px] font-medium';

/** The card of the app, before anything is sent or changed. It answers itself here, so its buttons are only drawn. */
function Asking({ approval, isPressed }: { approval: Approval; isPressed: boolean }) {
  if (!approval.card) return null;
  return (
    <Appear className="gap-3 rounded-[20px] border border-border bg-card p-3.5">
      <Question approval={approval} card={approval.card} more={0} isWhole />
      <div aria-hidden="true" className="flex gap-2">
        <span
          data-pressed={isPressed}
          className={cn(PILL, 'flex-1 bg-primary text-primary-foreground transition-[scale,opacity] duration-100 data-[pressed=true]:scale-95 data-[pressed=true]:opacity-80')}>
          Approve now
        </span>
        <span className={cn(PILL, 'px-3 text-soft-foreground')}>Decline</span>
      </div>
    </Appear>
  );
}

/** The chat of the app, with the parts that the app itself is made of. */
function Chat({ example }: { example: Example }) {
  const { message, question } = useExample(example);
  const isDone = message.status === 'finished';

  return (
    <>
      <div className="relative flex h-full flex-col overflow-clip rounded-t-[39px] bg-background">
        <Icon name="menu" className="absolute left-4 top-5 text-soft-foreground" />
        <div className="flex flex-col items-center pt-2">
          <Dolphin width={120} dot={1.3} mood={isDone ? 'writing' : 'thinking'} tricks={isDone ? 1 : 0} />
          <span className="-mt-3 rounded-full border border-border bg-card px-3 text-[13px]/[22px] font-medium">Dolphin</span>
        </div>
        <div className="flex flex-col gap-4 px-3.5 pt-5">
          <Appear className={cn(BUBBLE_PLACE, BUBBLE, 'px-3.5 py-2')}>
            <Text variant="message">{example.question}</Text>
          </Appear>
          {question ? <Asking {...question} /> : <Reply message={message} />}
        </div>
        <div
          aria-hidden="true"
          className="absolute inset-x-3 bottom-[72px] flex h-13 items-center gap-3 rounded-full border border-border bg-card pl-4 pr-2 text-[16px] text-muted-foreground shadow-dock">
          <Icon name="plus" className="text-foreground" />
          <span className="flex-1">Ask in any language</span>
          <span className="flex size-9 items-center justify-center rounded-full bg-primary">
            <Icon name="phone" className="text-primary-foreground" />
          </span>
        </div>
      </div>
      {isDone ? (
        <div className="deliver absolute -left-7 top-[366px] w-[236px] rounded-[20px] border border-border bg-card p-4 text-[14px]/[20px] shadow-float lg:-left-20 lg:w-[264px] xl:-left-40">
          <p className="mb-2.5 flex items-center gap-2.5 font-medium">
            <AppLogo app={example.app} />
            <span className="min-w-0 truncate">{titleOf(example.result)}</span>
          </p>
          <ResultView result={example.result} />
        </div>
      ) : null}
    </>
  );
}

interface HeroPhoneProps {
  ref: Ref<HTMLDivElement>;
  id?: string;
  labelledBy?: string;
  example: Example;
  className?: string;
}

/** The app on a phone that lies in the sea. The finished thing comes out of it. */
export function HeroPhone({ ref, id, labelledBy, example, className }: HeroPhoneProps) {
  return (
    <div
      ref={ref}
      id={id}
      role={labelledBy ? 'tabpanel' : 'group'}
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : `Example of a task in ${example.app}`}
      className={cn('phone w-[296px] sm:w-[312px]', className)}>
      <div className="afloat relative size-full rounded-t-[48px] bg-foreground p-[9px] shadow-float dark:bg-border-strong">
        <Chat key={example.app} example={example} />
      </div>
    </div>
  );
}
