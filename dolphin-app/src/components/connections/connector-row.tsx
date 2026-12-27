import { useState } from 'react';
import { View } from 'react-native';

import { AppTile, Tile } from '@/components/connections/app-tile';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { IconName } from '@/components/ui/icon-paths';
import { Reveal } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import type { Connector, ConnectorAction, ConnectorId } from '@/lib/connectors/api';

const DOES: Record<ConnectorId, string> = {
  gmail: 'Read, write and tidy mail',
  google_calendar: 'Read, create and manage events',
  google_drive: 'Find, download, organize and share files',
  google_docs: 'Read, create and edit documents',
  google_sheets: 'Read, create and edit spreadsheets',
  google_maps: 'Search places, directions and distances',
  github: 'Repos, issues, pull requests and workflows',
  linkedin: 'Profiles, posts, comments and page stats',
};

/** `unknown`: the server has not said yet how it is. */
export type ShownConnector = Omit<Connector, 'status'> & { status: Connector['status'] | 'unknown' };

interface ConnectorRowProps {
  connector: ShownConnector;
  /** What to say while the user is off to agree, or just back. */
  waitingFor: string | null;
  onConnect: () => void;
  onDisconnect: () => Promise<void>;
  onChangeAlerts: (isOn: boolean) => void;
  onChangeAlways: (action: string, isOn: boolean) => void;
}

/** One app: what it is for, or whose it is, and the one thing to do about it. */
export function ConnectorRow({
  connector,
  waitingFor,
  onConnect,
  onDisconnect,
  onChangeAlerts,
  onChangeAlways,
}: ConnectorRowProps) {
  const { id, name, status, newMailAlerts, actions } = connector;
  const [isOpen, setIsOpen] = useState(false);
  const isConnected = status === 'active';
  const canConnect = status === 'not_connected' || status === 'reconnect' || waitingFor !== null;

  return (
    <View>
      <View className="min-h-16 flex-row items-center gap-3 px-3.5 py-2.5">
        <AppTile app={id} />
        <View className="min-w-0 flex-1">
          <Text variant="title">{name}</Text>
          <Detail connector={connector} />
        </View>
        {isConnected ? (
          <Button title={isOpen ? 'Done' : 'Manage'} variant="ghost" onPress={() => setIsOpen(!isOpen)} />
        ) : canConnect ? (
          <Button
            title={status === 'reconnect' ? 'Reconnect' : 'Connect'}
            variant="primary"
            busyTitle={waitingFor ?? undefined}
            onPress={onConnect}
          />
        ) : status === 'unknown' ? (
          // The button takes its place once the server has said which one it is.
          <View aria-hidden className="h-9 w-[84px] rounded-full bg-muted" />
        ) : null}
      </View>
      <Reveal>
        {status === 'reconnect' || (isConnected && isOpen) ? (
          <View className="ml-[62px] gap-3 border-t border-border py-3 pr-3.5">
            {isConnected && id === 'gmail' ? (
              <View className="flex-row items-center gap-4">
                <View className="flex-1">
                  <Text variant="label">New mail alerts</Text>
                  <Text variant="note" tone="muted">
                    A notification when important mail comes in
                  </Text>
                </View>
                <Toggle label="New mail alerts" isOn={newMailAlerts} onChange={onChangeAlerts} />
              </View>
            ) : null}
            {isConnected && actions.length > 0 ? (
              <AlwaysApproved actions={actions} onChange={onChangeAlways} />
            ) : null}
            <Disconnect onDisconnect={onDisconnect} />
          </View>
        ) : null}
      </Reveal>
    </View>
  );
}

function Detail({ connector: { id, status, account } }: Pick<ConnectorRowProps, 'connector'>) {
  if (status === 'active') {
    return (
      <View className="flex-row items-center gap-1">
        <Icon name="check" size={14} className="text-success" />
        <Text accessibilityLabel={`Connected as ${account}`} variant="note" tone="soft" numberOfLines={1} className="shrink">
          {account}
        </Text>
      </View>
    );
  }
  const [text, tone] =
    status === 'reconnect'
      ? ([
          id === 'github'
            ? 'GitHub has signed Dolphin out'
            : id === 'linkedin'
              ? 'LinkedIn has signed Dolphin out'
              : 'Google has signed Dolphin out',
          'warning',
        ] as const)
      : ([status === 'unavailable' ? 'Not set up on this server' : DOES[id], 'muted'] as const);
  return (
    <Text variant="note" tone={tone} numberOfLines={2}>
      {text}
    </Text>
  );
}

/** What Dolphin may do here without asking. Everything else that changes something is asked about in the chat. */
function AlwaysApproved({
  actions,
  onChange,
}: {
  actions: ConnectorAction[];
  onChange: (action: string, isOn: boolean) => void;
}) {
  return (
    <View className="gap-1">
      <Text variant="label">Always approve</Text>
      <Text variant="note" tone="muted">
        Dolphin asks you first for everything that is off
      </Text>
      <View className="pt-1">
        {actions.map(({ id, label, isAlwaysApproved }) => (
          <View key={id} className="min-h-10 flex-row items-center gap-4">
            <Text variant="small" className="flex-1">
              {label}
            </Text>
            <Toggle
              label={`Always approve: ${label}`}
              isOn={isAlwaysApproved}
              onChange={(isOn) => onChange(id, isOn)}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

/** Asks once more, because connecting it again takes a while. */
function Disconnect({ onDisconnect }: { onDisconnect: () => Promise<void> }) {
  const [step, setStep] = useState<'idle' | 'sure' | 'busy'>('idle');

  async function confirm() {
    setStep('busy');
    await onDisconnect();
    setStep('idle');
  }

  return (
    <View className="flex-row flex-wrap items-center gap-2">
      <Text variant="note" tone="muted" className="min-w-[84px] flex-1">
        {step === 'idle' ? 'Stop using this account' : 'Are you sure?'}
      </Text>
      <View className="flex-row gap-2">
        <Button
          title="Disconnect"
          busyTitle={step === 'busy' ? 'Disconnecting…' : undefined}
          onPress={() => (step === 'idle' ? setStep('sure') : void confirm())}
        />
        {/* It comes to where the other button was, so a double click keeps it. */}
        {step === 'sure' ? <Button title="Keep" variant="ghost" onPress={() => setStep('idle')} /> : null}
      </View>
    </View>
  );
}

/** An app that cannot be connected yet. */
export function NextRow({ icon, name }: { icon: IconName; name: string }) {
  return (
    <View className="ml-[62px] h-14 flex-row items-center border-t border-border pr-3.5">
      <Tile className="absolute left-[-48px]">
        <Icon name={icon} className="text-muted-foreground" />
      </Tile>
      <Text variant="title" tone="muted" className="flex-1">
        {name}
      </Text>
      <Text variant="note" tone="muted">
        Soon
      </Text>
    </View>
  );
}
