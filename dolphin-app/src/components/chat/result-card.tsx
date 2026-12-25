import { type ReactNode, useState } from 'react';
import { TextInput, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { IconName } from '@/components/ui/icon-paths';
import { type Status, StatusBadge } from '@/components/ui/status-badge';
import { cn, CONTROL, CONTROL_IDLE } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { EmailCard, ResultCard, ToggleCard } from '@/lib/chat/types';

interface ResultCardViewProps {
  card: ResultCard;
  onChange: (card: ResultCard) => void;
}

const EMAIL_STATUS: Record<EmailCard['status'], Status & { outcome: string | null }> = {
  pending: { label: 'Needs approval', icon: 'clock', tone: 'warning', outcome: null },
  approved: {
    label: 'Approved',
    icon: 'check',
    tone: 'success',
    outcome: 'This is a preview, so nothing was sent.',
  },
  declined: {
    label: 'Declined',
    icon: 'close',
    tone: 'neutral',
    outcome: 'Nothing was sent.',
  },
};

const TOGGLE_COPY: Record<
  ToggleCard['kind'],
  { icon: IconName; on: Status; off: Status; turnOff: string; turnOn: string }
> = {
  event: {
    icon: 'calendar',
    on: { label: 'Added', icon: 'check', tone: 'success' },
    off: { label: 'Removed', icon: 'minus', tone: 'neutral' },
    turnOff: 'Undo',
    turnOn: 'Add back',
  },
  routine: {
    icon: 'repeat',
    on: { label: 'Active', icon: 'check', tone: 'success' },
    off: { label: 'Paused', icon: 'pause', tone: 'pending' },
    turnOff: 'Pause',
    turnOn: 'Resume',
  },
};

export function ResultCardView({ card, onChange }: ResultCardViewProps) {
  return card.kind === 'email' ? (
    <EmailCardView card={card} onChange={onChange} />
  ) : (
    <ToggleCardView card={card} onChange={onChange} />
  );
}

function EmailCardView({
  card,
  onChange,
}: {
  card: EmailCard;
  onChange: (card: EmailCard) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const status = EMAIL_STATUS[card.status];

  return (
    <CardFrame icon="mail" title="Email" status={status}>
      <View className="gap-1">
        <Detail label="To" value={card.to} />
        <Detail label="From" value={card.from} />
      </View>

      <View className="h-px bg-border" />

      {draft === null ? (
        <Text selectable className="web:wrap-anywhere">
          {card.body}
        </Text>
      ) : (
        <TextInput
          accessibilityLabel="Email text"
          autoFocus
          multiline
          onChangeText={setDraft}
          className={cn(
            'min-h-28 rounded-control p-3 align-top text-[16px] web:field-sizing-content web:resize-none',
            CONTROL,
            CONTROL_IDLE,
          )}
          value={draft}
        />
      )}

      {draft !== null ? (
        <View className="flex-row flex-wrap gap-2">
          <Button
            title="Save changes"
            variant="primary"
            onPress={() => {
              onChange({ ...card, body: draft.trim() || card.body });
              setDraft(null);
            }}
          />
          <Button title="Cancel" variant="ghost" onPress={() => setDraft(null)} />
        </View>
      ) : card.status === 'pending' ? (
        <View className="flex-row flex-wrap gap-2">
          <Button
            title="Approve"
            variant="primary"
            onPress={() => onChange({ ...card, status: 'approved' })}
          />
          <Button title="Edit" onPress={() => setDraft(card.body)} />
          <Button
            title="Decline"
            variant="ghost"
            onPress={() => onChange({ ...card, status: 'declined' })}
          />
        </View>
      ) : (
        <Text variant="small" tone="soft">
          {status.outcome}
        </Text>
      )}
    </CardFrame>
  );
}

function ToggleCardView({
  card,
  onChange,
}: {
  card: ToggleCard;
  onChange: (card: ToggleCard) => void;
}) {
  const { icon, on, off, turnOff, turnOn } = TOGGLE_COPY[card.kind];

  return (
    <CardFrame icon={icon} title={card.title} status={card.isActive ? on : off}>
      <View className="flex-row items-center gap-3">
        <Text variant="small" tone="soft" className="flex-1">
          {card.detail}
        </Text>
        <Button
          title={card.isActive ? turnOff : turnOn}
          onPress={() => onChange({ ...card, isActive: !card.isActive })}
        />
      </View>
    </CardFrame>
  );
}

interface CardFrameProps {
  icon: IconName;
  title: string;
  status: Status;
  children: ReactNode;
}

function CardFrame({ icon, title, status, children }: CardFrameProps) {
  return (
    <View className="w-full max-w-[520px] gap-3.5 rounded-2xl border border-border bg-card p-4">
      <View className="flex-row items-center gap-2">
        <Icon name={icon} className="text-muted-foreground" />
        <Text variant="title" className="flex-1">
          {title}
        </Text>
        <StatusBadge icon={status.icon} label={status.label} tone={status.tone} />
      </View>
      {children}
    </View>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row">
      <Text variant="small" tone="muted" className="w-12 shrink-0">
        {label}
      </Text>
      <Text selectable variant="small" className="min-w-0 flex-1 web:wrap-anywhere">
        {value}
      </Text>
    </View>
  );
}
