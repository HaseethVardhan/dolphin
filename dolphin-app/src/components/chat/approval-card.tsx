import { usePathname } from 'expo-router';
import { type ComponentRef, useRef, useState } from 'react';
import { View } from 'react-native';

import { FadeIn } from '@/components/chat/fade-in';
import { AppTile } from '@/components/connections/app-tile';
import { Button, TextLink } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { IconName } from '@/components/ui/icon-paths';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { useApproveShortcut } from '@/hooks/use-approve-shortcut';
import { shortcutLabel } from '@/hooks/use-shortcut';
import { approvalLabelsOf } from '@/lib/chat/labels';
import type { Approval, ApprovalCard as Card, Decision } from '@/lib/chat/types';
import { useDraftState } from '@/providers/attachments-provider';

/** Longer texts are folded, so that the buttons stay in sight. */
const FOLDED_LINES = 6;
const FOLDED_LENGTH = 320;

interface ApprovalsProps {
  approvals: Approval[];
  /** Without it, they are only to be read. */
  onDecide?: (approvalId: string, decision: Decision) => void;
  /** The question stands in the call at the top, and is not asked twice on one screen. */
  isInCall?: boolean;
}

/** What Dolphin has asked in one place of a reply: one question at a time, and a line for each that is over. */
export function Approvals({ approvals, onDecide, isInCall = false }: ApprovalsProps) {
  const pending = approvals.filter(({ status, card }) => status === 'pending' && card !== null);
  const [next] = pending;
  const decided = approvals.filter(({ status }) => status !== 'pending');

  return (
    <View className="w-full max-w-[520px] gap-1.5 py-1">
      {decided.map((approval) => (
        <FadeIn key={approval.id}>
          <Receipt approval={approval} isHeld={pending.length > 0 && approval.outcome === 'running'} />
        </FadeIn>
      ))}
      {next?.card && isInCall ? (
        <FadeIn key={`call ${next.id}`}>
          <Line icon="clock" tone="text-control" what={next.card.title} answer="Waiting in your call" />
        </FadeIn>
      ) : null}
      {next?.card && onDecide && !isInCall ? (
        <Appear key={next.id}>
          <QuestionCard
            approval={next}
            card={next.card}
            more={pending.length - 1}
            onDecide={(decision) => onDecide(next.id, decision)}
          />
        </Appear>
      ) : null}
    </View>
  );
}

export interface QuestionProps {
  approval: Approval;
  card: Card;
  /** How many wait behind it. */
  more: number;
  onDecide: (decision: Decision) => void;
}

function QuestionCard({ onDecide, ...question }: QuestionProps) {
  const { app, scope } = question.approval;

  return (
    <View
      aria-label={question.card.title}
      role="group"
      className="gap-4 rounded-[20px] border border-border bg-card p-4"
      style={{ borderCurve: 'continuous' }}>
      <Question {...question} />
      <Hint card={question.card} />
      <Answer appName={app.name} scope={scope} onDecide={onDecide} />
    </View>
  );
}

/** What it is about, without the hint and the buttons. `isWhole` does not fold a long text, for where it can be scrolled. */
export function Question({ approval: { app }, card, more, isWhole = false }: Omit<QuestionProps, 'onDecide'> & { isWhole?: boolean }) {
  const { title, details, text } = card;

  return (
    <>
      <View className="flex-row items-center gap-3">
        <AppTile app={app.id} />
        <View className="min-w-0 flex-1">
          <Text accessibilityRole="header" variant="title">
            {title}
          </Text>
          <Text variant="note" tone="muted" numberOfLines={1}>
            {app.account.includes(app.name) ? app.name : app.account}
          </Text>
        </View>
        {more > 0 ? (
          <Text variant="note" tone="muted" className="self-start tabular-nums">
            {`${more} more`}
          </Text>
        ) : null}
      </View>
      {details.length > 0 ? (
        <View className="gap-1">
          {details.map(({ label, value }) => (
            <View key={label} className="flex-row gap-3">
              <Text variant="small" tone="muted" className="w-[84px]">
                {label}
              </Text>
              <Text selectable variant="small" className="min-w-0 flex-1 web:wrap-anywhere">
                {value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {text ? <Writing key={text} text={text} isWhole={isWhole} /> : null}
    </>
  );
}

/** Right above the buttons, because it can be a warning that has to be seen before they are used. */
export function Hint({ card: { hint, isWarning } }: { card: Card }) {
  if (!hint) return null;
  return (
    <View className="flex-row gap-2">
      {isWarning ? <Icon name="alert" size={14} className="mt-[3px] text-warning" /> : null}
      <Text variant="note" tone={isWarning ? 'warning' : 'muted'} className="flex-1 web:wrap-anywhere">
        {hint}
      </Text>
    </View>
  );
}

/** All of what will be written. Nothing is approved that could not be read here. */
function Writing({ text, isWhole }: { text: string; isWhole: boolean }) {
  const isLong = !isWhole && (text.length > FOLDED_LENGTH || text.split('\n').length > FOLDED_LINES);
  const [isOpen, setIsOpen] = useState(!isLong);

  return (
    <View className="gap-2 rounded-xl bg-background px-3.5 py-3" style={{ borderCurve: 'continuous' }}>
      <Text
        selectable
        variant="small"
        numberOfLines={isOpen ? undefined : FOLDED_LINES}
        className="leading-[21px] web:whitespace-pre-wrap web:wrap-anywhere">
        {text}
      </Text>
      {isLong ? (
        <View className="flex-row">
          <TextLink title={isOpen ? 'Show less' : 'Show all'} onPress={() => setIsOpen(!isOpen)} />
        </View>
      ) : null}
    </View>
  );
}

interface AnswerProps {
  appName: string;
  scope: string | null;
  onDecide: (decision: Decision) => void;
  /** It stands in the call, which is narrow however wide the screen is, and on every screen. */
  isInCall?: boolean;
}

/** "Always" is asked once more, because it is about everything of its kind from now on. */
export function Answer({ appName, scope, onDecide, isInCall = false }: AnswerProps) {
  const [isAsking, setIsAsking] = useState(false);
  const half = cn('flex-1', !isInCall && 'sm:flex-none');
  const buttonsRef = useRef<ComponentRef<typeof View>>(null);
  const isInChat = usePathname() === '/chat';
  // The chat stays there while another screen shows, and the call is on every screen.
  const isShown = isInChat || isInCall;
  // With a file in the message box, the same keys send it.
  const hasFiles = useDraftState().files.length > 0;
  useApproveShortcut(buttonsRef, () => onDecide('approve'), isShown && !isAsking && !hasFiles);

  if (isAsking && scope) {
    return (
      <FadeIn>
        <View className="gap-3">
          <Text variant="small" tone="soft">
            {`${scope} without asking from now on? You can change this under Connections, in ${appName}.`}
          </Text>
          <View className="flex-row gap-2">
            <View className={half}>
              <Button title="Always approve" variant="primary" onPress={() => onDecide('always')} />
            </View>
            {/* It comes to where the other button was, so a double click allows nothing. */}
            <View className={half}>
              <Button title="Back" onPress={() => setIsAsking(false)} />
            </View>
          </View>
        </View>
      </FadeIn>
    );
  }

  return (
    <View ref={buttonsRef} className={cn('gap-2', !isInCall && 'sm:flex-row sm:items-center')}>
      <Button
        title="Approve now"
        variant="primary"
        keys={shortcutLabel('approve')}
        onPress={() => onDecide('approve')}
      />
      <View className={cn('flex-row gap-2', !isInCall && 'sm:flex-1')}>
        {scope ? (
          <View className={half}>
            <Button title="Always approve" onPress={() => setIsAsking(true)} />
          </View>
        ) : null}
        <View className={cn(half, !isInCall && 'sm:ml-auto')}>
          <Button title="Decline" variant="ghost" onPress={() => onDecide('decline')} />
        </View>
      </View>
    </View>
  );
}

interface ReceiptProps {
  approval: Approval;
  /** Nothing is done before every question is answered. */
  isHeld: boolean;
}

/** What is left of a question: what came of it, and what the user said. */
function Receipt({ approval, isHeld }: ReceiptProps) {
  const { what, answer } = approvalLabelsOf(approval);
  const { status, outcome } = approval;
  const isBad = outcome === 'failed';

  return (
    <Line
      icon={isBad ? 'alert' : isHeld ? 'clock' : status === 'approved' ? 'check' : 'minus'}
      tone={isBad ? 'text-warning' : status === 'approved' && !isHeld ? 'text-success' : 'text-control'}
      what={what}
      answer={answer && isHeld ? `${answer}, up next` : answer}
    />
  );
}

interface LineProps {
  icon: IconName;
  tone: string;
  what: string;
  answer: string | null;
}

function Line({ icon, tone, what, answer }: LineProps) {
  return (
    <View
      accessible
      aria-label={answer ? `${what}. ${answer}` : what}
      className="min-h-8 flex-row items-center gap-1.5 pl-1.5">
      <Icon name={icon} size={14} className={tone} />
      <Text variant="small" tone="soft" numberOfLines={1} className="shrink">
        {what}
      </Text>
      {answer ? (
        <Text variant="small" tone="soft" className="shrink-0">
          {`·  ${answer}`}
        </Text>
      ) : null}
    </View>
  );
}
