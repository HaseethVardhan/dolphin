import type { LucideIcon } from 'lucide-react-native';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import Mail from 'lucide-react-native/icons/mail';
import Repeat from 'lucide-react-native/icons/repeat';
import { type ReactNode, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { PillButton } from '@/components/chat/controls';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import type { EmailCard, ResultCard, ToggleCard } from '@/lib/chat/types';

interface ResultCardViewProps {
  card: ResultCard;
  onChange: (card: ResultCard) => void;
}

const EMAIL_STATUS: Record<EmailCard['status'], { badge: string; outcome: string | null }> = {
  pending: { badge: 'Needs approval', outcome: null },
  approved: {
    badge: 'Approved',
    outcome: 'This is a preview, so nothing was sent.',
  },
  declined: { badge: 'Declined', outcome: 'Nothing was sent.' },
};

const TOGGLE_COPY = {
  event: {
    icon: CalendarDays,
    on: 'Added',
    off: 'Removed',
    turnOff: 'Undo',
    turnOn: 'Add back',
  },
  routine: {
    icon: Repeat,
    on: 'Active',
    off: 'Paused',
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
  const theme = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const { badge, outcome } = EMAIL_STATUS[card.status];

  return (
    <CardFrame icon={Mail} title="Email" badge={badge} isHighlighted={card.status === 'pending'}>
      <View style={styles.fields}>
        <Field label="To" value={card.to} />
        <Field label="From" value={card.from} />
      </View>

      <ThemedView type="line" style={styles.divider} />

      {draft === null ? (
        <ThemedText selectable style={styles.emailBody}>
          {card.body}
        </ThemedText>
      ) : (
        <TextInput
          accessibilityLabel="Email text"
          autoFocus
          multiline
          onChangeText={setDraft}
          style={[styles.editor, { color: theme.text, backgroundColor: theme.backgroundElement }]}
          value={draft}
        />
      )}

      {draft !== null ? (
        <View style={styles.actions}>
          <PillButton
            title="Save changes"
            variant="primary"
            onPress={() => {
              onChange({ ...card, body: draft.trim() || card.body });
              setDraft(null);
            }}
          />
          <PillButton title="Cancel" variant="ghost" onPress={() => setDraft(null)} />
        </View>
      ) : card.status === 'pending' ? (
        <View style={styles.actions}>
          <PillButton
            title="Approve"
            variant="primary"
            onPress={() => onChange({ ...card, status: 'approved' })}
          />
          <PillButton title="Edit" onPress={() => setDraft(card.body)} />
          <PillButton
            title="Decline"
            variant="ghost"
            onPress={() => onChange({ ...card, status: 'declined' })}
          />
        </View>
      ) : (
        <ThemedText type="smallRegular" themeColor="textSecondary">
          {outcome}
        </ThemedText>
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
  const copy = TOGGLE_COPY[card.kind];

  return (
    <CardFrame
      icon={copy.icon}
      title={card.title}
      badge={card.isActive ? copy.on : copy.off}
      isHighlighted={card.isActive}>
      <View style={styles.toggleRow}>
        <ThemedText type="smallRegular" themeColor="textSecondary" style={styles.toggleDetail}>
          {card.detail}
        </ThemedText>
        <PillButton
          title={card.isActive ? copy.turnOff : copy.turnOn}
          onPress={() => onChange({ ...card, isActive: !card.isActive })}
        />
      </View>
    </CardFrame>
  );
}

interface CardFrameProps {
  icon: LucideIcon;
  title: string;
  badge: string;
  isHighlighted: boolean;
  children: ReactNode;
}

function CardFrame({ icon: Icon, title, badge, isHighlighted, children }: CardFrameProps) {
  const theme = useTheme();

  return (
    <View style={[styles.card, { borderColor: theme.line }]}>
      <View style={styles.cardHeader}>
        <Icon color={theme.textSecondary} size={18} strokeWidth={1.75} />
        <ThemedText style={styles.cardTitle}>{title}</ThemedText>
        <ThemedView type="backgroundElement" style={styles.badge}>
          <ThemedText
            accessibilityLiveRegion="polite"
            themeColor={isHighlighted ? 'text' : 'textSecondary'}
            style={styles.badgeText}>
            {badge}
          </ThemedText>
        </ThemedView>
      </View>
      {children}
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <ThemedText type="smallRegular" themeColor="textSecondary" style={styles.fieldLabel}>
        {label}
      </ThemedText>
      <ThemedText selectable type="smallRegular" style={styles.fieldValue}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    maxWidth: 520,
    padding: 16,
    gap: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: 600,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: 500,
  },
  fields: {
    gap: 4,
  },
  field: {
    flexDirection: 'row',
  },
  fieldLabel: {
    width: 48,
  },
  fieldValue: {
    flex: 1,
  },
  divider: {
    height: 1,
  },
  emailBody: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: 400,
  },
  editor: {
    minHeight: 112,
    marginHorizontal: -4,
    padding: 12,
    borderRadius: 12,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  toggleDetail: {
    flex: 1,
  },
});
