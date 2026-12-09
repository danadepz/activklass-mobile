import React from 'react';
import { View, Text, TouchableOpacity, Linking } from 'react-native';
import { Contest, contestLabel } from '../lib/contests';

const TONE: Record<string, { box: string; text: string }> = {
  pending: { box: 'bg-amber-500/10 border-amber-500/30', text: 'text-amber-500' },
  approved: { box: 'bg-emerald-500/10 border-emerald-500/30', text: 'text-emerald-500' },
  rejected: { box: 'bg-red-500/10 border-red-500/30', text: 'text-rose-500' },
};

/**
 * A filed contest, in place of the Contest button: its status, the evidence
 * the student attached, and -- when rejected -- the teacher's note.
 */
export default function ContestStatus({ contest }: { contest: Contest }) {
  const tone = TONE[contest.status as string] ?? TONE.pending;
  return (
    <View className="items-end max-w-[160px]" testID={`contest-status-${contest.status ?? 'pending'}`}>
      <View className={`px-2.5 py-1 rounded-full border ${tone.box}`}>
        <Text className={`text-[10px] font-bold ${tone.text}`}>{contestLabel(contest.status)}</Text>
      </View>
      {contest.excuse_url ? (
        <TouchableOpacity
          accessibilityRole="link"
          onPress={() => Linking.openURL(contest.excuse_url as string).catch(() => {})}
        >
          <Text className="text-accent-text text-[10px] font-semibold mt-1">Your evidence</Text>
        </TouchableOpacity>
      ) : null}
      {contest.status === 'rejected' && contest.resolution_note ? (
        <Text className="text-ink-faint text-[10px] mt-1 text-right leading-snug">
          Teacher&apos;s note: {contest.resolution_note}
        </Text>
      ) : null}
    </View>
  );
}
