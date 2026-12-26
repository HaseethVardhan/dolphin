import type { Token, Tokens } from 'marked';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import { REPLY_BUBBLE } from '@/components/chat/rise';
import { SideScroller } from '@/components/chat/side-scroller';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { fitColumns, needOf } from '@/lib/markdown/columns';
import { inline } from '@/lib/markdown/plain-text';

/** Around the columns, on both sides together, with the border. */
const EDGES = 10;
const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right' };

interface DataTableProps {
  table: Tokens.Table;
  renderInline: (tokens: Token[]) => ReactNode;
}

/** A card like the bubbles around it. Room keeps the rows apart, so it needs no lines. */
export function DataTable({ table: { header, rows, align }, renderInline }: DataTableProps) {
  const needs = header.map((_, column) =>
    needOf([header, ...rows].map((row) => inline(row[column].tokens))),
  );
  const wanted = needs.reduce((sum, need) => sum + need.wanted, EDGES);
  // The card asks for all it wants, and is told how much there is.
  const [room, setRoom] = useState(wanted);
  const widths = fitColumns(needs, room - EDGES);

  return (
    <View
      className={cn(REPLY_BUBBLE, 'max-w-full overflow-hidden')}
      onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width)}
      style={{ width: wanted, borderCurve: 'continuous' }}>
      <SideScroller
        label="Table"
        className="rounded-[20px]"
        contentContainerClassName="px-1 py-1.5">
        <View>
          {[header, ...rows].map((row, rowIndex) => (
            <View key={rowIndex} className="flex-row">
              {row.map((cell, column) => (
                <View key={column} className="px-3 py-2" style={{ width: widths[column] }}>
                  <Text
                    selectable
                    variant="small"
                    className={cn(
                      'tabular-nums web:wrap-anywhere',
                      ALIGN[align[column] ?? 'left'],
                      rowIndex === 0 && 'font-semibold',
                    )}>
                    {renderInline(cell.tokens)}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </SideScroller>
    </View>
  );
}
