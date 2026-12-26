import { View } from 'react-native';

import { Activity } from '@/components/chat/activity';
import { TextLink } from '@/components/ui/button';
import { Appear } from '@/components/ui/motion';

interface WorkLineProps {
  label: string;
  onStop: () => void;
}

/** What Dolphin goes on with while the user chats. It is one Dolphin, so it is one line, whatever is behind it. */
export function WorkLine({ label, onStop }: WorkLineProps) {
  return (
    <Appear>
      <View className="flex-row items-center gap-3">
        <View className="shrink">
          <Activity label={label} />
        </View>
        <TextLink title="Stop" label={`Stop: ${label}`} onPress={onStop} />
      </View>
    </Appear>
  );
}
