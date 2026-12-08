import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useRequireAuth } from '../../src/hooks/useRequireAuth';
import { StatusBar } from 'expo-status-bar';
import {
  AppNotification,
  listMyNotifications,
  markAllRead,
  markRead,
} from '../../src/lib/notifications';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColors } from '../../src/theme';

/**
 * Everything a teacher has sent this student.
 *
 * Reached from the bell in the dashboard header, not from the tab bar — four
 * tabs is the whole navigation, and notifications are something you check
 * rather than somewhere you live.
 */

function NotificationIcon({ type, color }: { type?: string | null; color: string }) {
  let name: keyof typeof Ionicons.glyphMap = 'notifications-outline';
  if (type === 'score') name = 'stats-chart-outline';
  else if (type === 'attendance_contest') name = 'calendar-outline';
  else if (type === 'grade_contest') name = 'create-outline';
  else if (type === 'quiz_published') name = 'document-text-outline';

  return <Ionicons name={name} size={18} color={color} style={{ marginRight: 12, marginTop: 2 }} />;
}

/**
 * The quiz a quiz_published notice is about, from its link
 * (/student/classes/{classId}/quizzes/{quizId}, the web's player route).
 */
function quizFromLink(link: string | null | undefined): { classId: string; quizId: string } | null {
  const m = /^\/student\/classes\/([^/?#]+)\/quizzes\/([^/?#]+)/.exec(link ?? '');
  return m ? { classId: decodeURIComponent(m[1]), quizId: decodeURIComponent(m[2]) } : null;
}

/** Where a contest notification opens on the class screen. */
const CONTEST_TAB: Record<string, string> = {
  grade_contest: 'grades',
  attendance_contest: 'attendance',
};

function timeAgo(millis: number | null): string {
  if (millis == null) return 'just now';
  const mins = Math.floor((Date.now() - millis) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return days < 7 ? `${days}d ago` : new Date(millis).toLocaleDateString();
}

function formatExactDateTime(millis: number | null): string {
  if (millis == null) return '';
  const d = new Date(millis);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function NotificationsScreen() {
  useRequireAuth();
  const c = useThemeColors();
  const router = useRouter();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await listMyNotifications());
      setError(null);
    } catch {
      setError('Could not load your notifications. Pull down to try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const unread = items.filter((n) => !n.read).length;

  const handleMarkAll = async () => {
    // Optimistic: the badge should clear on the tap, not on the round trip.
    setItems((list) => list.map((n) => ({ ...n, read: true })));
    try {
      await markAllRead(items);
    } catch {
      load();
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      <StatusBar style="auto" />

      <View className="px-6 pt-6 pb-4 border-b border-hairline flex-row justify-between items-center">
        <View className="flex-row items-center">
          <TouchableOpacity
            onPress={() => router.back()}
            className="w-10 h-10 items-center justify-center bg-surface border border-hairline rounded-xl mr-3"
          >
            <Ionicons name="arrow-back" size={20} color={c.ink} />
          </TouchableOpacity>
          <View>
            <Text className="text-accent-text text-xs font-bold uppercase tracking-wider">
              Notifications
            </Text>
            <Text className="text-ink text-xl font-extrabold font-sans">
              {unread > 0 ? `${unread} unread` : 'All caught up'}
            </Text>
          </View>
        </View>

        {unread > 0 && (
          <TouchableOpacity
            onPress={handleMarkAll}
            className="px-3 py-2 bg-surface border border-hairline rounded-xl"
          >
            <Text className="text-ink-soft text-xs font-bold">Mark all read</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#6366f1" />
        </View>
      ) : (
        <ScrollView
          className="flex-1 px-6 py-4"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              tintColor="#6366f1"
            />
          }
        >
          {error && (
            <View className="bg-red-950/20 border border-red-500/20 rounded-2xl p-4 mb-4">
              <Text className="text-danger text-xs leading-relaxed">{error}</Text>
            </View>
          )}

          {items.length === 0 ? (
            <View className="bg-surface/40 border border-hairline rounded-2xl p-8 items-center my-16">
              <Ionicons name="notifications-off-outline" size={36} color={c.inkFaint} style={{ marginBottom: 12 }} />
              <Text className="text-ink text-base font-bold">Nothing yet</Text>
              <Text className="text-ink-faint text-xs text-center mt-2 leading-relaxed">
                Your teacher will send you a note here when a score is posted or a request is
                resolved.
              </Text>
            </View>
          ) : (
            items.map((n) => (
              <TouchableOpacity
                key={n.id}
                activeOpacity={0.8}
                onPress={() => {
                  if (!n.read) {
                    setItems((list) =>
                      list.map((x) => (x.id === n.id ? { ...x, read: true } : x))
                    );
                    markRead(n.id).catch(() => load());
                  }
                  // A decided contest opens where its outcome shows: the
                  // class's Grades or Attendance tab. Other types stay put.
                  const tab = CONTEST_TAB[n.type ?? ''];
                  if (tab && n.class_id) {
                    router.push({ pathname: '/student/class/[classId]', params: { classId: n.class_id, tab } });
                  }
                  // A newly published quiz opens the quiz itself; the player
                  // decides whether it can be taken yet.
                  const quiz = n.type === 'quiz_published' ? quizFromLink(n.link) : null;
                  if (quiz) {
                    router.push({ pathname: '/student/quiz-player', params: quiz });
                  }
                }}
                className={`border rounded-2xl p-4 mb-3 ${
                  n.read ? 'bg-surface/40 border-hairline' : 'bg-surface border-accent/30'
                }`}
              >
                <View className="flex-row items-start">
                  <NotificationIcon type={n.type} color={n.read ? c.inkMuted : c.accentText} />
                  <View className="flex-1">
                    <Text
                      className={`text-sm leading-relaxed ${
                        n.read ? 'text-ink-muted' : 'text-ink font-semibold'
                      }`}
                    >
                      {n.message}
                    </Text>
                    <View className="mt-2">
                      <Text className="text-ink-muted text-[10px] font-semibold">
                        {timeAgo(n.created_at)}
                      </Text>
                      {n.created_at && (
                        <Text className="text-ink-faint text-[9px] mt-0.5">
                          {formatExactDateTime(n.created_at)}
                        </Text>
                      )}
                    </View>
                  </View>
                  {!n.read && <View className="w-2 h-2 rounded-full bg-accent mt-1.5 ml-2" />}
                </View>
              </TouchableOpacity>
            ))
          )}
          <View className="h-10" />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
