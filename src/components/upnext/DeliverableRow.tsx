import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColors } from '../../theme';
import { Deliverable, KIND_LABEL } from '../../lib/deliverables';
import WindowChip from './WindowChip';

/**
 * One deliverable as Up Next lists it: kind and class, title, the window chip
 * -- the web's DeliverableRow. Shared by the list and the calendar's day list
 * so the two views read the same.
 */
export default function DeliverableRow({
  item,
  now,
  onPress,
}: {
  item: Deliverable;
  now: number;
  onPress: (item: Deliverable) => void;
}) {
  const c = useThemeColors();
  const kind = KIND_LABEL[item.kind] ?? KIND_LABEL.other;
  return (
    <TouchableOpacity
      onPress={() => onPress(item)}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${kind}, ${item.title}${item.className ? `, ${item.className}` : ''}`}
      className="flex-row items-center px-3 py-2.5 mt-2 rounded-xl border border-hairline bg-surface min-h-[56px]"
    >
      <View className="w-9 h-9 rounded-lg bg-sunken items-center justify-center mr-3">
        <Text className="text-base">{item.source === 'quiz' ? '📝' : '📋'}</Text>
      </View>
      <View className="flex-1 pr-2">
        <Text className="text-ink-muted text-[10px] font-bold uppercase tracking-wider" numberOfLines={1}>
          {kind}{item.className ? ` · ${item.className}` : ''}
        </Text>
        <Text className="text-ink text-sm font-bold mt-0.5" numberOfLines={1}>{item.title}</Text>
        <View className="mt-1.5">
          <WindowChip item={item} now={now} />
        </View>
      </View>
      <Ionicons name="chevron-forward" size={16} color={c.inkFaint} />
    </TouchableOpacity>
  );
}
