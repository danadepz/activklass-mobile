import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColors } from '../../theme';
import { Deliverable, DeliverableState, formatDay, stateOf } from '../../lib/deliverables';
import { dotColor } from './WindowChip';
import DeliverableRow from './DeliverableRow';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MAX_DOTS = 3;
const LEGEND: [DeliverableState, string][] = [
  ['due_today', 'Due today'],
  ['open', 'Due later'],
  ['overdue', 'Overdue'],
  ['closed', 'Closed'],
  ['done', 'Done'],
];

/** 'YYYY-MM-DD' in local time -- the key a day's items are grouped under. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** The deliverables due on each day. Undated items have no day and are not drawn. */
export function groupByDay(items: Deliverable[]): Map<string, Deliverable[]> {
  const out = new Map<string, Deliverable[]>();
  for (const item of items) {
    if (!item.dueAt) continue;
    const key = dayKey(item.dueAt);
    if (!out.has(key)) out.set(key, []);
    out.get(key)!.push(item);
  }
  return out;
}

/** One month's cells, Sunday first: leading blanks, then a Date per day, padded to whole weeks. */
export function monthCells(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1);
  const cells: (Date | null)[] = Array.from({ length: first.getDay() }, () => null);
  const days = new Date(year, month + 1, 0).getDate();
  for (let d = 1; d <= days; d += 1) cells.push(new Date(year, month, d));
  while (cells.length % 7) cells.push(null);
  return cells;
}

/**
 * A month of the student's deliverables -- the web's MonthCalendar: a dot per
 * item on the day it is due, coloured by its state; tap a day to list them.
 */
export default function MonthCalendar({
  items,
  now,
  onPress,
}: {
  items: Deliverable[];
  now: number;
  onPress: (item: Deliverable) => void;
}) {
  const c = useThemeColors();
  const today = new Date(now);
  const [view, setView] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selected, setSelected] = useState<string | null>(null);

  const byDay = groupByDay(items);
  const cells = monthCells(view.year, view.month);
  const todayKey = dayKey(today);
  const selectedItems = selected ? byDay.get(selected) ?? [] : [];
  const shift = (delta: number) => {
    const d = new Date(view.year, view.month + delta, 1);
    setView({ year: d.getFullYear(), month: d.getMonth() });
    setSelected(null);
  };

  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return (
    <View>
      <View className="flex-row items-center justify-between mb-2">
        <TouchableOpacity onPress={() => shift(-1)} accessibilityLabel="Previous month" className="w-10 h-10 items-center justify-center rounded-lg border border-hairline">
          <Ionicons name="chevron-back" size={16} color={c.ink} />
        </TouchableOpacity>
        <Text className="text-ink text-sm font-bold">{MONTHS[view.month]} {view.year}</Text>
        <TouchableOpacity onPress={() => shift(1)} accessibilityLabel="Next month" className="w-10 h-10 items-center justify-center rounded-lg border border-hairline">
          <Ionicons name="chevron-forward" size={16} color={c.ink} />
        </TouchableOpacity>
      </View>

      <View className="flex-row">
        {WEEKDAYS.map((w) => (
          <Text key={w} className="flex-1 text-center text-ink-faint text-[10px] font-bold py-1">{w}</Text>
        ))}
      </View>

      {weeks.map((week, wi) => (
        <View key={wi} className="flex-row">
          {week.map((date, di) => {
            if (!date) return <View key={`b-${wi}-${di}`} className="flex-1 m-0.5" />;
            const key = dayKey(date);
            const dayItems = byDay.get(key) ?? [];
            const isToday = key === todayKey;
            const isSelected = key === selected;
            return (
              <TouchableOpacity
                key={key}
                onPress={() => setSelected(isSelected ? null : key)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${date.getDate()} ${MONTHS[view.month]}${dayItems.length ? `, ${dayItems.length} due` : ''}`}
                className={`flex-1 m-0.5 min-h-[44px] items-center pt-1 rounded-lg ${
                  isSelected ? 'bg-amber-500/15' : ''
                } ${isToday ? 'border-2 border-accent' : 'border border-hairline'}`}
              >
                <Text className={`text-xs ${isToday ? 'text-accent-text font-bold' : dayItems.length ? 'text-ink font-bold' : 'text-ink-muted'}`}>
                  {date.getDate()}
                </Text>
                {dayItems.length > 0 && (
                  <View className="flex-row items-center mt-1">
                    {dayItems.slice(0, MAX_DOTS).map((item) => (
                      <View
                        key={`${item.source}:${item.id}`}
                        style={{ width: 5, height: 5, borderRadius: 3, marginHorizontal: 1, backgroundColor: dotColor(c, stateOf(item, now)) }}
                      />
                    ))}
                    {dayItems.length > MAX_DOTS && <Text className="text-ink-muted text-[8px] ml-0.5">+{dayItems.length - MAX_DOTS}</Text>}
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      ))}

      <View className="flex-row flex-wrap mt-2">
        {LEGEND.map(([state, label]) => (
          <View key={state} className="flex-row items-center mr-3 mt-1">
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dotColor(c, state), marginRight: 4 }} />
            <Text className="text-ink-muted text-[10px]">{label}</Text>
          </View>
        ))}
      </View>

      {selected && (
        <View className="mt-3">
          <Text className="text-ink-muted text-[11px] font-bold uppercase tracking-wider">
            {selected === todayKey ? 'Today' : formatDay(new Date(`${selected}T00:00`))} ·{' '}
            {selectedItems.length === 0 ? 'nothing due' : `${selectedItems.length} due`}
          </Text>
          {selectedItems.map((item) => (
            <DeliverableRow key={`${item.source}:${item.id}`} item={item} now={now} onPress={onPress} />
          ))}
        </View>
      )}
    </View>
  );
}
