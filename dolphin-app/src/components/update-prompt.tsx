import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { AppState, Linking, Modal, Platform, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import {
  type AppUpdateManifest,
  checkForAppUpdate,
  parseVersionCode,
} from '@/lib/app-update';

export function getInstalledAndroidVersion() {
  return {
    versionName: Constants.expoConfig?.version ?? '1.0.0',
    versionCode: parseVersionCode(
      Constants.expoConfig?.android?.versionCode ?? Constants.expoConfig?.version,
    ),
  };
}

/** Checks version.json on Android launch and when returning to the foreground. */
export function UpdatePrompt() {
  const [update, setUpdate] = useState<AppUpdateManifest | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<number | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android') return;

    let active = true;
    const check = async () => {
      const { versionCode } = getInstalledAndroidVersion();
      const result = await checkForAppUpdate({ currentVersionCode: versionCode });
      if (!active) return;
      if (result.status === 'available') {
        setUpdate(result.latest);
      } else if (result.status === 'up-to-date') {
        setUpdate(null);
      }
    };

    void check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  if (Platform.OS !== 'android' || !update) return null;
  if (!update.forceUpdate && dismissedVersion === update.versionCode) return null;

  return (
    <UpdateModal
      update={update}
      onClose={update.forceUpdate ? undefined : () => setDismissedVersion(update.versionCode)}
    />
  );
}

export function UpdateModal({
  update,
  onClose,
}: {
  update: AppUpdateManifest;
  onClose?: () => void;
}) {
  const [isOpening, setIsOpening] = useState(false);

  async function handleUpdate() {
    setIsOpening(true);
    try {
      await Linking.openURL(update.apkUrl);
    } finally {
      setIsOpening(false);
    }
  }

  return (
    <Modal
      transparent
      animationType="fade"
      visible
      onRequestClose={() => onClose?.()}>
      <View className="flex-1 items-center justify-center bg-black/50 p-6">
        <View className="w-full max-w-sm gap-4 rounded-[20px] border border-border bg-card p-5">
          <View className="gap-1">
            <Text level={2} variant="title">
              Update available
            </Text>
            <Text variant="small" tone="soft">
              Dolphin {update.versionName} is ready to download.
            </Text>
          </View>
          {update.notes ? (
            <Text variant="small" tone="muted">
              {update.notes}
            </Text>
          ) : null}
          <View className="flex-row justify-end gap-2 pt-1">
            {onClose ? (
              <Button title="Later" variant="secondary" onPress={onClose} />
            ) : null}
            <Button
              title="Download update"
              busyTitle={isOpening ? 'Opening…' : undefined}
              variant="primary"
              onPress={() => void handleUpdate()}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
