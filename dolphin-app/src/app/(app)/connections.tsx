import * as Linking from 'expo-linking';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import * as WebBrowser from 'expo-web-browser';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { ConnectorRow, type ShownConnector } from '@/components/connections/connector-row';
import { ErrorAction } from '@/components/error-action';
import { SectionScreen } from '@/components/shell/section-screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import {
  completeConnector,
  disconnectConnector,
  listConnectors,
  type ReturnParams,
  setAlwaysApproved,
  setNewMailAlerts,
  startConnector,
} from '@/lib/connectors/api';
import { type Message, messageOf } from '@/lib/message';
import { useAuth } from '@/providers/auth-provider';

/** What is shown until the server has said how it is. */
const NOT_ASKED_YET: ShownConnector[] = [
  { id: 'gmail', name: 'Gmail', status: 'unknown', account: null, newMailAlerts: false, actions: [] },
  { id: 'google_calendar', name: 'Google Calendar', status: 'unknown', account: null, newMailAlerts: false, actions: [] },
  { id: 'google_drive', name: 'Google Drive', status: 'unknown', account: null, newMailAlerts: false, actions: [] },
  { id: 'google_docs', name: 'Google Docs', status: 'unknown', account: null, newMailAlerts: false, actions: [] },
  { id: 'google_sheets', name: 'Google Sheets', status: 'unknown', account: null, newMailAlerts: false, actions: [] },
  { id: 'github', name: 'GitHub', status: 'unknown', account: null, newMailAlerts: false, actions: [] },
  { id: 'linkedin', name: 'LinkedIn', status: 'unknown', account: null, newMailAlerts: false, actions: [] },
];

/** What to ask Dolphin about once it is connected. */
const ABOUT: Record<ShownConnector['id'], string> = {
  gmail: 'your mail',
  google_calendar: 'your calendar',
  google_drive: 'your files',
  google_docs: 'your documents',
  google_sheets: 'your spreadsheets',
  google_maps: 'places and directions',
  github: 'your repositories',
  linkedin: 'your page and your posts',
};

const PENDING_CONNECTOR_KEY = 'dolphin.pending_connector';

function savePendingConnector(id: ShownConnector['id']) {
  if (Platform.OS !== 'web') return;
  try {
    window.sessionStorage.setItem(PENDING_CONNECTOR_KEY, id);
  } catch {}
}

function readPendingConnector(): ShownConnector['id'] | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const stored = window.sessionStorage.getItem(PENDING_CONNECTOR_KEY);
    return NOT_ASKED_YET.find(({ id }) => id === stored)?.id ?? null;
  } catch {
    return null;
  }
}

function clearPendingConnector() {
  if (Platform.OS !== 'web') return;
  try {
    window.sessionStorage.removeItem(PENDING_CONNECTOR_KEY);
  } catch {}
}

export function generateMetadata(): Metadata {
  return { title: 'Connections · Dolphin', robots: { index: false } };
}

export default function ConnectionsScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  const router = useRouter();
  const { attempt, session_uri, status } = useLocalSearchParams<ReturnParams>();
  const isReturning = Boolean(attempt || session_uri || status);

  const [connectors, setConnectors] = useState(NOT_ASKED_YET);
  const [connectingId, setConnectingId] = useState<ShownConnector['id'] | null>(() =>
    isReturning ? readPendingConnector() : null,
  );
  const [error, setError] = useState<{ message: Message; canReload: boolean } | null>(null);
  const [connected, setConnected] = useState<Pick<ShownConnector, 'id' | 'name'> | null>(null);

  // What was asked for before the last change is out of date when it comes.
  const latestRef = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const turn = ++latestRef.current;
    try {
      const next = await listConnectors(userId);
      if (turn !== latestRef.current) return;
      setConnectors(next);
      setError((current) => (current?.canReload ? null : current));
    } catch (cause) {
      if (turn !== latestRef.current) return;
      setError({ message: messageOf('Could not load your connections', cause), canReload: true });
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      if (isReturning) return;
      void load();
      return () => {
        setError(null);
        setConnected(null);
      };
    }, [isReturning, load]),
  );

  // On the web the page was gone meanwhile, and what came of it is in the address.
  useEffect(() => {
    if (!userId || !isReturning) return;
    completeConnector(userId, { attempt, session_uri, status })
      .then((next) => {
        setError(null);
        setConnected(next);
      })
      .catch((cause) => setError(notConnected(cause)))
      // Without it in the address, the screen loads what there is now.
      .then(() => {
        clearPendingConnector();
        setConnectingId(null);
        router.replace('/connections');
      });
  }, [userId, isReturning, attempt, session_uri, status, router]);

  // Going back in the browser shows the page as it was left.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const stay = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      clearPendingConnector();
      setConnectingId(null);
    };
    window.addEventListener('pageshow', stay);
    return () => window.removeEventListener('pageshow', stay);
  }, []);

  function replace(next: ShownConnector) {
    latestRef.current++;
    setConnectors((all) => all.map((one) => (one.id === next.id ? next : one)));
  }

  async function connect({ id, name }: ShownConnector) {
    if (!userId) return;
    setError(null);
    setConnected(null);
    setConnectingId(id);
    try {
      const isWeb = Platform.OS === 'web';
      const returnUrl = isWeb ? `${window.location.origin}/connections` : Linking.createURL('/connections');
      const url = await startConnector(userId, id, returnUrl);
      if (isWeb) {
        savePendingConnector(id);
        window.location.assign(url);
        return;
      }
      const result = await WebBrowser.openAuthSessionAsync(url, returnUrl);
      if (result.type === 'success') {
        const next = await completeConnector(userId, paramsIn(result.url));
        if (next) replace(next);
        setConnected(next);
      }
    } catch (cause) {
      setError(notConnected(cause, name));
    }
    setConnectingId(null);
  }

  async function disconnect({ id, name }: ShownConnector) {
    if (!userId) return;
    setError(null);
    setConnected(null);
    try {
      const { isRevoked } = await disconnectConnector(userId, id);
      if (!isRevoked) {
        setError({
          message: {
            title: `${name} is disconnected`,
            advice:
              id === 'github'
                ? 'GitHub did not confirm it. To be sure, revoke Composio under Applications in your GitHub Settings.'
                : id === 'linkedin'
                  ? 'LinkedIn did not confirm it. To be sure, remove Composio under Permitted services in your LinkedIn Settings.'
                  : 'Google did not confirm it. To be sure, remove Composio under Security in your Google Account.',
          },
          canReload: false,
        });
      }
    } catch (cause) {
      setError({ message: messageOf(`${name} is still connected`, cause), canReload: false });
    }
    await load();
  }

  async function changeAlerts(connector: ShownConnector, isOn: boolean) {
    if (!userId) return;
    replace({ ...connector, newMailAlerts: isOn });
    try {
      replace(await setNewMailAlerts(userId, connector.id, isOn));
      setError(null);
    } catch (cause) {
      replace(connector);
      setError({ message: messageOf('Could not change the alerts', cause), canReload: false });
    }
  }

  async function changeAlways(connector: ShownConnector, action: string, isOn: boolean) {
    if (!userId) return;
    const switched = (isAlwaysApproved: boolean) => (one: ShownConnector) =>
      one.id === connector.id
        ? { ...one, actions: one.actions.map((other) => (other.id === action ? { ...other, isAlwaysApproved } : other)) }
        : one;
    latestRef.current++;
    setConnectors((all) => all.map(switched(isOn)));
    try {
      await setAlwaysApproved(userId, connector.id, action, isOn);
      setError(null);
    } catch (cause) {
      setConnectors((all) => all.map(switched(!isOn)));
      setError({ message: messageOf('Could not change what is approved', cause), canReload: false });
    }
  }

  return (
    <SectionScreen title="Connections" intro="The apps Dolphin can use for you.">
      {error ? (
        <Alert
          tone="destructive"
          message={error.message}
          action={
            error.canReload || error.message.isSignedOut ? (
              <ErrorAction message={error.message} onRetry={load} />
            ) : undefined
          }
        />
      ) : null}
      {connected ? (
        <Alert
          tone="success"
          message={{ title: `${connected.name} is connected`, advice: `Ask about ${ABOUT[connected.id]} in the chat.` }}
          action={<Button title="Go to chat" onPress={() => router.navigate('/chat')} />}
        />
      ) : null}
      <View className="gap-3">
        <View className="overflow-hidden rounded-2xl border border-border bg-card">
          {connectors.map((connector, index) => (
            <Fragment key={connector.id}>
              {index > 0 ? <View className="ml-[62px] border-t border-border" /> : null}
              <ConnectorRow
                connector={connector}
                waitingFor={connectingId === connector.id ? (isReturning ? 'Connecting…' : 'Opening…') : null}
                onConnect={() => void connect(connector)}
                onDisconnect={() => disconnect(connector)}
                onChangeAlerts={(isOn) => void changeAlerts(connector, isOn)}
                onChangeAlways={(action, isOn) => void changeAlways(connector, action, isOn)}
              />
            </Fragment>
          ))}
        </View>
        <Text variant="note" tone="soft" className="px-1">
          You may see the name Composio, the service that keeps your sign-in safe. Dolphin asks you before it
          sends or changes anything, unless you always approve it.
        </Text>
      </View>
    </SectionScreen>
  );
}

function paramsIn(url: string): ReturnParams {
  const { queryParams } = Linking.parse(url);
  const read = (name: string) => {
    const value = queryParams?.[name];
    return typeof value === 'string' ? value : undefined;
  };
  return { attempt: read('attempt'), session_uri: read('session_uri'), status: read('status') };
}

function notConnected(cause: unknown, name?: string) {
  return { message: messageOf(name ? `${name} is not connected` : 'Could not connect', cause), canReload: false };
}
