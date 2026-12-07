import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColors } from '../../theme';
import { Buckets, Deliverable, bucket } from '../../lib/deliverables';
import { DeliverablesResult, loadStudentDeliverables } from '../../lib/studentDeliverables';
import DeliverableRow from './DeliverableRow';
import MonthCalendar from './MonthCalendar';

const VIEW_KEY = 'ak.student.upNext.view';

/** The list's sections, in the web's order; empty ones are hidden. */
export const SECTIONS: [keyof Buckets, string][] = [
  ['overdue', 'Overdue'],
  ['today', 'Due today'],
  ['thisWeek', 'This week'],
  ['later', 'Later'],
  ['notYetOpen', 'Not open yet'],
];

export const EMPTY_TEXT = "Nothing due. Check your classes' Modules tabs for what to read.";

/** How many open items show before "Show all". Finished stays folded either way. */
const PREVIEW = 5;

/**
 * "Up Next" -- everything the student has to finish across every class,
 * soonest first, as sections or a month calendar. The mobile port of the web
 * dashboard's UpNextPanel: same data (lib/studentDeliverables), same sections
 * (bucket() in lib/deliverables), same words. The list/calendar choice is
 * remembered on the phone.
 *
 * Tapping a quiz opens it -- or, once the student has finished it, its
 * result (as the Modules tab does); a task opens its class's Modules tab.
 */
export default function UpNextPanel({
  studentId,
  reloadToken = 0,
  now: nowProp,
}: {
  studentId: string;
  /** Bumped by the screen to reload (on focus). */
  reloadToken?: number;
  /** Tests pin the moment; the screen uses the clock. */
  now?: number;
}) {
  const c = useThemeColors();
  const router = useRouter();
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [data, setData] = useState<DeliverablesResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [showDone, setShowDone] = useState(false);
  // The moment the sections are cut against: set on mount and on each reload,
  // not read from the clock during render.
  const [clock, setClock] = useState(() => Date.now());
  const now = nowProp ?? clock;

  useEffect(() => {
    AsyncStorage.getItem(VIEW_KEY)
      .then((v) => { if (v === 'calendar') setView('calendar'); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!studentId) return;
    let alive = true;
    loadStudentDeliverables(studentId)
      .then((result) => {
        if (!alive) return;
        setData(result);
        setFailed(false);
        setClock(Date.now());
      })
      .catch((err) => {
        console.error('[UpNext] load failed:', err);
        if (alive) setFailed(true);
      });
    return () => { alive = false; };
  }, [studentId, reloadToken]);

  const choose = (next: 'list' | 'calendar') => {
    setView(next);
    AsyncStorage.setItem(VIEW_KEY, next).catch(() => {});
  };

  const open = (item: Deliverable) => {
    if (item.source === 'quiz') {
      if (item.done && item.latestAttemptId) {
        router.push({ pathname: '/student/quiz-feedback', params: { attemptId: item.latestAttemptId } });
      } else {
        router.push({ pathname: '/student/quiz-player', params: { quizId: item.id, classId: item.classId } });
      }
    } else {
      router.push({ pathname: '/student/class/[classId]', params: { classId: item.classId, tab: 'syllabus' } });
    }
  };

  const items = data?.items ?? [];
  const buckets = bucket(items, now);

  // The open sections, cut to PREVIEW rows in order unless "Show all".
  let budget = showAll ? Infinity : PREVIEW;
  const totalOpen = SECTIONS.reduce((n, [key]) => n + buckets[key].length, 0);
  const visible = SECTIONS.map(([key, title]) => {
    const rows = buckets[key].slice(0, Math.max(0, budget));
    budget -= rows.length;
    return { key, title, rows, total: buckets[key].length };
  }).filter((s) => s.rows.length > 0);

  const toggle = (key: 'list' | 'calendar', label: string) => (
    <TouchableOpacity
      key={key}
      onPress={() => choose(key)}
      accessibilityRole="button"
      accessibilityState={{ selected: view === key }}
      className={`px-3 py-1.5 rounded-md ${view === key ? 'bg-accent' : ''}`}
    >
      <Text className={`text-xs font-bold ${view === key ? 'text-on-accent' : 'text-ink-muted'}`}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View>
      <View className="flex-row items-center justify-between mt-7 mb-2.5">
        <Text className="text-ink-soft text-xs font-bold uppercase tracking-wider">Up Next</Text>
        <View className="flex-row p-0.5 rounded-lg border border-hairline bg-surface">
          {toggle('list', 'List')}
          {toggle('calendar', 'Calendar')}
        </View>
      </View>

      <View className="bg-surface border border-hairline rounded-xl px-3 pt-1 pb-3">
        {!data && !failed ? (
          <ActivityIndicator size="small" color={c.accent} className="my-6" />
        ) : failed ? (
          <Text className="text-ink-muted text-xs py-4 text-center">
            Your deadlines could not be loaded right now. Pull down or reopen this tab to try again.
          </Text>
        ) : (
          <>
            {data!.failed.length > 0 && (
              <Text className="text-ink-muted text-[11px] mt-2 p-2 rounded-lg bg-amber-500/10">
                Some of your classes could not be loaded ({data!.failed.map((f) => f.label).join(', ')}), so their
                deadlines are not listed here.
              </Text>
            )}

            {view === 'calendar' ? (
              <View className="pt-2">
                <MonthCalendar items={items} now={now} onPress={open} />
              </View>
            ) : (
              <>
                {totalOpen === 0 && (
                  <Text className="text-ink-muted text-xs text-center py-4">{EMPTY_TEXT}</Text>
                )}
                {visible.map((s) => (
                  <View key={s.key} className="mt-2">
                    <Text className="text-ink-muted text-[11px] font-bold uppercase tracking-wider mt-1">
                      {s.title} <Text className="text-ink-faint">· {s.total}</Text>
                    </Text>
                    {s.rows.map((item) => (
                      <DeliverableRow key={`${item.source}:${item.id}`} item={item} now={now} onPress={open} />
                    ))}
                  </View>
                ))}
                {totalOpen > PREVIEW && (
                  <TouchableOpacity
                    onPress={() => setShowAll((v) => !v)}
                    accessibilityRole="button"
                    className="flex-row items-center justify-center py-2.5 mt-1 min-h-[44px]"
                  >
                    <Text className="text-accent-text text-xs font-semibold mr-1">
                      {showAll ? 'Show fewer' : `Show all (${totalOpen})`}
                    </Text>
                    <Ionicons name={showAll ? 'chevron-up' : 'chevron-down'} size={14} color={c.accentText} />
                  </TouchableOpacity>
                )}
                {buckets.done.length > 0 && (
                  <View className="mt-3">
                    <TouchableOpacity
                      onPress={() => setShowDone((v) => !v)}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: showDone }}
                      className="flex-row items-center py-2 min-h-[36px]"
                    >
                      <Ionicons name={showDone ? 'caret-down' : 'caret-forward'} size={11} color={c.inkMuted} />
                      <Text className="text-ink-muted text-[11px] font-bold uppercase tracking-wider ml-1.5">
                        Finished <Text className="text-ink-faint">· {buckets.done.length}</Text>
                      </Text>
                    </TouchableOpacity>
                    {showDone &&
                      buckets.done.map((item) => (
                        <DeliverableRow key={`${item.source}:${item.id}`} item={item} now={now} onPress={open} />
                      ))}
                  </View>
                )}
              </>
            )}
          </>
        )}
      </View>
    </View>
  );
}
