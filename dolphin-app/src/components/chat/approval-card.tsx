import { usePathname } from 'expo-router';
import { type ComponentRef, useRef, useState } from 'react';
import { View } from 'react-native';

import { FadeIn } from '@/components/chat/fade-in';
import { AppTile } from '@/components/connections/app-tile';
import { Button, TextLink } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Appear } from '@/components/ui/motion';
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
}

/** What Dolphin has asked in one place of a reply: one question at a time, and a line for each that is over. */
export function Approvals({ approvals, onDecide }: ApprovalsProps) {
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
      {next?.card && onDecide ? (
        <Appear key={next.id}>
          <Question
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

interface QuestionProps {
  approval: Approval;
  card: Card;
  /** How many wait behind it. */
  more: number;
  onDecide: (decision: Decision) => void;
}

function Question({ approval: { app, scope }, card, more, onDecide }: QuestionProps) {
  const { title, details, text, hint, isWarning } = card;

  return (
    <View
      aria-label={title}
      role="group"
      className="gap-4 rounded-[20px] border border-border bg-card p-4"
      style={{ borderCurve: 'continuous' }}>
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
      {text ? <Writing key={text} text={text} /> : null}
      {hint ? (
        <View className="flex-row gap-2">
          {isWarning ? <Icon name="alert" size={14} className="mt-[3px] text-warning" /> : null}
          <Text variant="note" tone={isWarning ? 'warning' : 'muted'} className="flex-1 web:wrap-anywhere">
            {hint}
          </Text>
        </View>
      ) : null}
      <Answer appName={app.name} scope={scope} onDecide={onDecide} />
    </View>
  );
}

/** All of what will be written. Nothing is approved that could not be read here. */
function Writing({ text }: { text: string }) {
  const isLong = text.length > FOLDED_LENGTH || text.split('\n').length > FOLDED_LINES;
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
}

/** "Always" is asked once more, because it is about everything of its kind from now on. */
function Answer({ appName, scope, onDecide }: AnswerProps) {
  const [isAsking, setIsAsking] = useState(false);
  const buttonsRef = useRef<ComponentRef<typeof View>>(null);
  // The chat stays there while another screen shows.
  const isShown = usePathname() === '/chat';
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
            <View className="flex-1 sm:flex-none">
              <Button title="Always approve" variant="primary" onPress={() => onDecide('always')} />
            </View>
            {/* It comes to where the other button was, so a double click allows nothing. */}
            <View className="flex-1 sm:flex-none">
              <Button title="Back" onPress={() => setIsAsking(false)} />
            </View>
          </View>
        </View>
      </FadeIn>
    );
  }

  return (
    <View ref={buttonsRef} className="gap-2 sm:flex-row sm:items-center">
      <Button
        title="Approve now"
        variant="primary"
        keys={shortcutLabel('approve')}
        onPress={() => onDecide('approve')}
      />
      <View className="flex-row gap-2 sm:flex-1">
        {scope ? (
          <View className="flex-1 sm:flex-none">
            <Button title="Always approve" onPress={() => setIsAsking(true)} />
          </View>
        ) : null}
        <View className="flex-1 sm:ml-auto sm:flex-none">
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
    <View
      accessible
      aria-label={answer ? `${what}. ${answer}` : what}
      className="min-h-8 flex-row items-center gap-1.5 pl-1.5">
      <Icon
        name={isBad ? 'alert' : isHeld ? 'clock' : status === 'approved' ? 'check' : 'minus'}
        size={14}
        className={isBad ? 'text-warning' : status === 'approved' && !isHeld ? 'text-success' : 'text-control'}
      />
      <Text variant="small" tone="soft" numberOfLines={1} className="shrink">
        {what}
      </Text>
      {answer ? (
        <Text variant="small" tone="soft" className="shrink-0">
          {`·  ${answer}${isHeld ? ', up next' : ''}`}
        </Text>
      ) : null}
    </View>
  );
}
