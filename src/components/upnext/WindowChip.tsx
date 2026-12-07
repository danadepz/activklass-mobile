import React from 'react';
import { View, Text } from 'react-native';
import { useThemeColors, ThemeColors } from '../../theme';
import { Deliverable, DeliverableState, describeWindow, stateOf } from '../../lib/deliverables';

/** Per state: chip classes and the calendar dot -- the web's STATE_TONE, in theme tokens. */
const TONE: Record<DeliverableState, { chip: string; text: string; dot: keyof ThemeColors }> = {
  scheduled: { chip: 'bg-sunken border-hairline', text: 'text-ink-muted', dot: 'inkFaint' },
  open: { chip: 'bg-accent/10 border-accent/30', text: 'text-accent-text', dot: 'accentText' },
  due_today: { chip: 'bg-amber-500/10 border-amber-500/40', text: 'text-warning', dot: 'warning' },
  overdue: { chip: 'bg-red-500/10 border-red-500/30', text: 'text-danger', dot: 'danger' },
  closed: { chip: 'bg-sunken border-hairline', text: 'text-ink-muted', dot: 'inkMuted' },
  done: { chip: 'bg-emerald-500/10 border-emerald-500/30', text: 'text-success', dot: 'success' },
};

/** The dot colour a state is drawn in, shared with the calendar. */
export function dotColor(c: ThemeColors, state: DeliverableState): string {
  return c[TONE[state]?.dot ?? 'accentText'];
}

/** "Due today, 11:59 PM" · "Overdue since …" -- the sentence comes from describeWindow(). */
export default function WindowChip({ item, now }: { item: Deliverable; now: number }) {
  const c = useThemeColors();
  const state = stateOf(item, now);
  const tone = TONE[state] ?? TONE.open;
  return (
    <View className={`self-start flex-row items-center px-2 py-0.5 rounded-full border ${tone.chip}`}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dotColor(c, state), marginRight: 5 }} />
      <Text className={`text-[11px] font-bold ${tone.text}`}>{describeWindow(item, now)}</Text>
    </View>
  );
}
