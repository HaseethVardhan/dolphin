import { useRouter } from 'expo-router';
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SmallDolphin } from '@/components/dolphin/small-dolphin';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { AgreementNote } from '@/components/welcome/agreement-note';

/**
 * For whoever was here before there was a welcome that asks, or went past it with a task. What they were writing stays
 * behind it. Settings can be reached without a yes, because that is where an account is deleted.
 */
export function AgreementCard({ onAgree }: { onAgree: () => void }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => {}}>
      <View
        className="flex-1 items-center justify-end bg-black/20 px-3 md:justify-center dark:bg-black/50"
        style={{ paddingBottom: Math.max(insets.bottom, 12), paddingTop: insets.top }}>
        <View
          className="w-full max-w-[400px] gap-4 rounded-[20px] border border-border bg-card p-5"
          style={{ borderCurve: 'continuous' }}>
          <SmallDolphin width={48} className="text-foreground" />
          <View className="gap-1.5">
            <Text level={1} variant="heading">
              Before you go on
            </Text>
            <AgreementNote />
          </View>
          <View className="flex-row gap-2">
            <Button title="Agree" variant="primary" onPress={onAgree} />
            <Button title="Open Settings" variant="ghost" onPress={() => router.navigate('/settings')} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
