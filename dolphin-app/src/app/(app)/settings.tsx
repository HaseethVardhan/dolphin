import type { Metadata } from 'expo-router/server';
import { type ReactNode, useState } from 'react';
import { Platform, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { VoiceList } from '@/components/call/voice-picker';
import { DeleteAccount } from '@/components/delete-account';
import { DeleteData } from '@/components/delete-data';
import { KeyboardCard } from '@/components/keyboard-card';
import { NotificationsCard } from '@/components/notifications/notifications-card';
import { Avatar } from '@/components/shell/avatar';
import { SectionScreen } from '@/components/shell/section-screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InlineLink } from '@/components/ui/inline-link';
import { Segmented } from '@/components/ui/segmented';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { UsageCard } from '@/components/usage-card';
import { getInstalledAndroidVersion, UpdateModal } from '@/components/update-prompt';
import { type AppUpdateManifest, checkForAppUpdate } from '@/lib/app-update';
import { CONTACT_EMAIL } from '@/lib/contact';
import type { Message } from '@/lib/message';
import { type Preferences, setPreference, usePreference } from '@/lib/preferences';
import { useAuth } from '@/providers/auth-provider';

const THEMES: { value: Preferences['theme']; label: string }[] = [
  { value: 'system', label: 'Automatic' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function generateMetadata(): Metadata {
  return { title: 'Settings · Dolphin', robots: { index: false } };
}

export default function SettingsScreen() {
  const { user } = useAuth();
  const theme = usePreference('theme');
  const isLively = usePreference('isDolphinLively');
  const isMotionReduced = useReducedMotion();

  return (
    <SectionScreen title="Settings" intro="Your account, and how Dolphin sounds and looks.">
      <Account />
      {user ? <NotificationsCard userId={user.id} /> : null}
      {user ? <UsageCard userId={user.id} /> : null}
      <Card>
        <View>
          <Text level={2} variant="title">
            Voice on calls
          </Text>
          <Text variant="small" tone="soft">
            Tap one to hear it. You can change it during a call too.
          </Text>
        </View>
        <VoiceList />
      </Card>
      <Card>
        <Text level={2} variant="title">
          Appearance
        </Text>
        <Segmented
          label="Appearance"
          options={THEMES}
          value={theme}
          onChange={(next) => setPreference('theme', next)}
        />
      </Card>
      <Card>
        <View className="flex-row items-center gap-4">
          <View className="flex-1">
            <Text level={2} variant="title">
              Let Dolphin move
            </Text>
            <Text variant="small" tone="soft">
              {isMotionReduced
                ? 'Your device asks for less motion, so Dolphin stays still.'
                : 'It swims, flips and dives. Turn it off for a calmer screen.'}
            </Text>
          </View>
          <Toggle
            label="Let Dolphin move"
            isOn={isLively && !isMotionReduced}
            disabled={isMotionReduced}
            onChange={(next) => setPreference('isDolphinLively', next)}
          />
        </View>
      </Card>
      <KeyboardCard />
      {Platform.OS === 'android' ? <AppUpdatesCard /> : null}
      <Help />
      {user ? <DeleteData userId={user.id} /> : null}
      {user ? <DeleteAccount userId={user.id} /> : null}
    </SectionScreen>
  );
}

function Account() {
  const { user, signOut } = useAuth();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const email = user?.email ?? 'Your account';

  async function handleSignOut() {
    setError(null);
    setIsSigningOut(true);
    const result = await signOut();
    setIsSigningOut(false);
    setError(result.error);
  }

  return (
    <View className="gap-3">
      <Card>
        <View className="flex-row flex-wrap items-center gap-3">
          <Avatar email={email} />
          {/* Wide enough to say which account it is. On a phone the button goes under it. */}
          <View className="min-w-[200px] flex-1">
            <Text variant="note" tone="muted">
              Signed in as
            </Text>
            <Text selectable variant="title" className="web:wrap-anywhere">
              {email}
            </Text>
          </View>
          <Button
            title="Sign out"
            busyTitle={isSigningOut ? 'Signing out…' : undefined}
            onPress={handleSignOut}
          />
        </View>
      </Card>
      {error ? <Alert tone="destructive" message={error} /> : null}
    </View>
  );
}

function Help() {
  return (
    <Card>
      <Text level={2} variant="title">
        Help
      </Text>
      <View className="flex-row flex-wrap gap-x-6 gap-y-3">
        {CONTACT_EMAIL ? (
          <Text variant="label">
            <InlineLink href={`mailto:${CONTACT_EMAIL}`}>Write to us</InlineLink>
          </Text>
        ) : null}
        <Text variant="label">
          <InlineLink href="/privacy">Privacy</InlineLink>
        </Text>
        <Text variant="label">
          <InlineLink href="/terms">Terms</InlineLink>
        </Text>
      </View>
    </Card>
  );
}

function AppUpdatesCard() {
  const { versionName, versionCode } = getInstalledAndroidVersion();
  const [isChecking, setIsChecking] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [available, setAvailable] = useState<AppUpdateManifest | null>(null);

  async function handleCheck() {
    setIsChecking(true);
    setStatus(null);
    const result = await checkForAppUpdate({ currentVersionCode: versionCode });
    setIsChecking(false);

    if (result.status === 'available') {
      setAvailable(result.latest);
    } else if (result.status === 'up-to-date') {
      setStatus(`You are on the latest version (${result.latest.versionName}).`);
    } else if (result.status === 'unconfigured') {
      setStatus('Update URL is not configured yet.');
    } else {
      setStatus(result.message);
    }
  }

  return (
    <Card>
      <View className="flex-row flex-wrap items-center justify-between gap-3">
        <View className="flex-1 gap-0.5">
          <Text level={2} variant="title">
            App updates
          </Text>
          <Text variant="small" tone="soft">
            Version {versionName}
            {versionCode !== null ? ` (build ${versionCode})` : ''}
          </Text>
        </View>
        <Button
          title="Check for updates"
          busyTitle={isChecking ? 'Checking…' : undefined}
          onPress={() => void handleCheck()}
        />
      </View>
      {status ? (
        <Text variant="small" tone="muted">
          {status}
        </Text>
      ) : null}
      {available ? (
        <UpdateModal
          update={available}
          onClose={available.forceUpdate ? undefined : () => setAvailable(null)}
        />
      ) : null}
    </Card>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <View className="gap-4 rounded-[20px] border border-border bg-card p-4">{children}</View>;
}
