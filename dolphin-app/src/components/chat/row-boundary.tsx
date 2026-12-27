import { Component, type ReactNode } from 'react';
import { View } from 'react-native';

import { CopyButton } from '@/components/ui/copy-button';
import { Text } from '@/components/ui/text';

interface RowBoundaryProps {
  /** What the message says, as it was written. */
  text: string;
  children: ReactNode;
}

/** A message that cannot be drawn shows its bare words, and never takes the chat along. */
export class RowBoundary extends Component<RowBoundaryProps, { isBroken: boolean }> {
  state = { isBroken: false };

  static getDerivedStateFromError() {
    return { isBroken: true };
  }

  // The next words of a reply that is still written may be all that was missing.
  componentDidUpdate(previous: RowBoundaryProps) {
    if (this.state.isBroken && previous.text !== this.props.text) this.setState({ isBroken: false });
  }

  render() {
    const { text, children } = this.props;
    if (!this.state.isBroken) return children;
    return (
      <View role="article" className="gap-1">
        <View className="flex-row items-center gap-1">
          <Text variant="note" tone="soft">
            This message cannot be shown as it was meant.
          </Text>
          {text ? <CopyButton label="Copy it" getText={() => text} /> : null}
        </View>
        {text ? (
          <Text selectable variant="message" className="web:wrap-anywhere">
            {text}
          </Text>
        ) : null}
      </View>
    );
  }
}
