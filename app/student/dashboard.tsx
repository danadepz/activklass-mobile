import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useRequireAuth } from '../../src/hooks/useRequireAuth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { Svg, Circle } from 'react-native-svg';
import { auth, db } from '../../src/config/firebase';
import { teacherNameFor } from '../../src/lib/teachers';
import { loadOverallStanding, standingLabel } from '../../src/lib/studentData';
import { useAuth } from '../../src/context/AuthContext';
import { StatusBar } from 'expo-status-bar';
import { watchMyNotifications } from '../../src/lib/notifications';
import {
  GuardianLinkDoc,
  approveGuardianLink,
  canManageOwnLinks,
  listMyGuardians,
  revokeGuardianLink,
} from '../../src/lib/guardianCodes';
import { useThemeColors } from '../../src/theme';
import ClassStandingForecast from '../../src/components/ClassStandingForecast';
import UpNextPanel from '../../src/components/upnext/UpNextPanel';
import { ForecastInputs, forecastInputsFor, loadQuizEvidence } from '../../src/lib/studentForecast';
import { Ionicons } from '@expo/vector-icons';

// Interface for classes data structure in dashboard
interface ClassItem {
  id: string;
  subject: string;
  section: string | null;
  teacher_name?: string;
  school_year: string | null;
  grade_level?: string | null;
}

/** Minimum gap between focus refreshes of the forecast evidence. */
const FOCUS_REFRESH_MS = 30_000;

/* How many rows each list shows before "Show all". A student in ten classes
   had ten full-height forecast cards and ten class cards stacked on one
   screen; the rest are one tap away, never dropped. */
const FORECAST_PREVIEW = 3;
const CLASS_PREVIEW = 4;

function SectionHeader({ title }: { title: string }) {
  return (
    <Text className="text-ink-soft text-xs font-bold uppercase tracking-wider mt-7 mb-2.5">
      {title}
    </Text>
  );
}

/** The "Show all (n)" / "Show fewer" row at the foot of a grouped list. */
function ShowAllToggle({ expanded, total, onPress }: { expanded: boolean; total: number; onPress: () => void }) {
  const c = useThemeColors();
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      className="flex-row items-center justify-center py-3 min-h-[44px]"
    >
      <Text className="text-accent-text text-xs font-semibold mr-1">
        {expanded ? 'Show fewer' : `Show all (${total})`}
      </Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={c.accentText} />
    </TouchableOpacity>
  );
}

export default function StudentDashboard() {
  useRequireAuth();
  const c = useThemeColors();
  const router = useRouter();
  const { profile } = useAuth();
  
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [activeRemediations, setActiveRemediations] = useState<any[]>([]);
  const [pendingGuardians, setPendingGuardians] = useState<GuardianLinkDoc[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [consentBusy, setConsentBusy] = useState<string | null>(null);
  const [showAllForecasts, setShowAllForecasts] = useState(false);
  const [showAllClasses, setShowAllClasses] = useState(false);
  /* Up Next reloads whenever the student comes back to this tab -- after
     sitting a quiz or handing work in. The first focus is the mount, which
     already loads, so it is skipped. */
  const [upNextToken, setUpNextToken] = useState(0);
  const upNextFocused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (upNextFocused.current) setUpNextToken((n) => n + 1);
      upNextFocused.current = true;
    }, [])
  );

  const [loading, setLoading] = useState(true);
  /* Read from Firestore, not invented. These were useState(90) and
     useState(96) with nothing ever setting them, so every student saw the
     same two numbers over the words "Honor Standing" while the web showed
     their real marks. null means "not loaded or none recorded" and is
     rendered as such rather than as a zero. */
  const [overallGrade, setOverallGrade] = useState<number | null>(null);
  const [attendanceRate, setAttendanceRate] = useState<number | null>(null);
  /* One forecast per class, each from that class's own grade, attendance and
     quiz evidence -- never pooled across classes (the model's inputs are per
     class). null while loading, so no forecast is requested on half the
     evidence. */
  const [forecasts, setForecasts] = useState<ForecastInputs[] | null>(null);
  // Two generation tokens, each taken SYNCHRONOUSLY before any await, so the
  // newest call always holds the highest number:
  //   snapshotSeq -- one per class snapshot; guards the class list, which an
  //                  older snapshot must not write once a newer one exists
  //                  (its teacher-name reads can resolve last);
  //   loadSeq     -- one per evidence load (snapshot or focus refresh); only
  //                  the newest load may write grades and forecasts.
  const snapshotSeq = useRef(0);
  const loadSeq = useRef(0);
  // The enrolled class ids from the last snapshot, and when evidence was last
  // read -- what the focus refresh below needs.
  const classIdsRef = useRef<string[] | null>(null);
  const lastLoadAt = useRef(0);

  /* Grades, attendance and quiz evidence for these classes, one-shot reads.
     Grades and attendance come from the same documents the web reads, so the
     two cannot show a student different numbers. */
  const loadStanding = useCallback(async (classIds: string[]) => {
    const uid = profile?.id;
    const seq = ++loadSeq.current;
    lastLoadAt.current = Date.now();
    if (!uid || !classIds.length) {
      setForecasts([]);
      return;
    }
    const [standing, quizEvidence] = await Promise.all([
      loadOverallStanding(classIds, uid),
      loadQuizEvidence(classIds, uid),
    ]);
    if (seq !== loadSeq.current) return;
    setOverallGrade(standing.average);
    setAttendanceRate(standing.attendanceRate);
    setForecasts(classIds.map((classId, i) => forecastInputsFor({
      classId,
      studentId: uid,
      entry: standing.entries.find((e) => e.class_id === classId) ?? null,
      attendance: standing.attendance[i] ?? null,
      evidence: quizEvidence[classId] ?? null,
    })));
  }, [profile?.id]);

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;

    // 1. Fetch Enrolled Classes in Real-Time
    const classesQuery = query(
      collection(db, 'classes'),
      where('student_ids', 'array-contains', user.uid)
    );

    const unsubscribeClasses = onSnapshot(classesQuery, async (snapshot) => {
      const gen = ++snapshotSeq.current;
      const classList: ClassItem[] = [];

      for (const docSnap of snapshot.docs) {
        const data = docSnap.data();
        const teacherName = await teacherNameFor(data.teacher_id);

        classList.push({
          id: docSnap.id,
          subject: data.subject || 'Untitled class',
          section: data.section || null,
          teacher_name: teacherName,
          school_year: data.school_year || data.academic_year || null,
          grade_level: data.grade_level || null,
        });
      }
      // A newer snapshot arrived while the teacher names were read: it owns the list.
      if (gen !== snapshotSeq.current) return;
      setClasses(classList);
      classIdsRef.current = classList.map((c) => c.id);
      await loadStanding(classIdsRef.current);
      if (gen === snapshotSeq.current) setLoading(false);
    }, (err) => {
      // The listener has ended. Whatever already loaded stays; only a screen
      // that never got evidence stops waiting for it.
      console.error('Error listening to classes:', err);
      setForecasts((current) => current ?? []);
      setLoading(false);
    });

    // 2. Fetch Active Remediations
    const remediationQuery = query(
      collection(db, 'remediations'),
      where('student_id', '==', user.uid)
    );
    const unsubscribeRemediations = onSnapshot(remediationQuery, (snapshot) => {
      const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setActiveRemediations(list);
    });

    return () => {
      unsubscribeClasses();
      unsubscribeRemediations();
    };
  }, [profile, loadStanding]);

  /* Re-read the evidence when the student comes back to this tab -- after
     sitting a quiz, or later once a teacher has graded -- instead of holding
     a snapshot until the app restarts. One-shot reads, no new listener.
     shortcut: refreshes on focus at most every 30 s, so a return within 30 s
     of the last load shows the earlier figures; a listener on quiz_attempts and
     the entry would be the upgrade if that ever matters. The first focus is
     skipped by the null check: the class snapshot does the first load. */
  useFocusEffect(
    useCallback(() => {
      const ids = classIdsRef.current;
      if (ids && Date.now() - lastLoadAt.current > FOCUS_REFRESH_MS) {
        loadStanding(ids).catch((e) => console.error('[StudentDashboard] refresh:', e));
      }
    }, [loadStanding])
  );

  /* Live, so the badge clears the moment the notifications screen marks one
     read rather than waiting for this screen to be refocused. */
  useEffect(
    () => watchMyNotifications((items) => setUnreadCount(items.filter((n) => !n.read).length)),
    []
  );

  /* Guardians awaiting this student's approval.
     Read straight from guardian_links, which is where the guardian app now
     writes them. Only adults see this banner: a minor's guardian is approved
     the moment the code is redeemed and is never pending, and a minor cannot
     act on the link anyway -- firestore.rules gates the write on is_minor. */
  const loadPendingGuardians = useCallback(async () => {
    if (!canManageOwnLinks(profile?.birthdate)) {
      setPendingGuardians([]);
      return;
    }
    try {
      const links = await listMyGuardians();
      setPendingGuardians(links.filter((g) => g.status !== 'approved'));
    } catch (e) {
      console.error('[StudentDashboard] guardian links:', e);
    }
  }, [profile?.birthdate]);

  useFocusEffect(
    useCallback(() => {
      loadPendingGuardians();
    }, [loadPendingGuardians])
  );

  const handleConsentAction = async (link: GuardianLinkDoc, approve: boolean) => {
    setConsentBusy(link.link_id);
    try {
      // There is no 'declined' state on a link -- declining is a revoke, which
      // removes the connection outright.
      await (approve ? approveGuardianLink(link.link_id) : revokeGuardianLink(link.link_id));
      await loadPendingGuardians();
    } catch (e) {
      console.error('[StudentDashboard] consent action:', e);
    } finally {
      setConsentBusy(null);
    }
  };

  const getGreeting = () => {
    const hrs = new Date().getHours();
    if (hrs < 12) return 'Good Morning';
    if (hrs < 18) return 'Good Afternoon';
    return 'Good Evening';
  };

  // Circular progress dimensions
  const ringSize = 96;
  const radius = 40;
  const strokeWidth = 8;
  const circumference = 2 * Math.PI * radius;
  /* A percentage grade fills the ring. A CHED point-scale average (1.0-5.0,
     lower is better) would read as an almost-empty circle, so it draws none. */
  const ringRatio =
    overallGrade != null && overallGrade > 5 ? Math.min(overallGrade / 100, 1) : null;
  const strokeDashoffset = circumference - (ringRatio ?? 0) * circumference;

  const visibleForecasts =
    forecasts && !showAllForecasts ? forecasts.slice(0, FORECAST_PREVIEW) : forecasts;
  const visibleClasses = showAllClasses ? classes : classes.slice(0, CLASS_PREVIEW);

  return (
    // Top edge only: the tab bar already sits above the system navigation bar,
    // so a bottom inset here just leaves an empty strip above the tabs.
    <SafeAreaView edges={['top']} className="flex-1 bg-canvas">
      <StatusBar style="auto" />
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 }}
      >

        {/* Welcome Header */}
        <View className="flex-row justify-between items-center mt-4">
          <View>
            <Text className="text-ink-muted text-xs font-semibold uppercase tracking-widest">{getGreeting()}</Text>
            <Text className="text-ink text-2xl font-extrabold font-sans mt-1">
              {profile?.first_name || 'Student'} 👋
            </Text>
          </View>
          {/* Logout used to live here, a thumb-width from nothing else, so a
              stray tap ended the session. It belongs in Profile, which is where
              the guardian side already keeps it. The bell takes its place. */}
          <TouchableOpacity
            onPress={() => router.push('/student/notifications')}
            accessibilityRole="button"
            accessibilityLabel={
              unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'
            }
            className="w-11 h-11 items-center justify-center bg-surface border border-hairline rounded-xl"
          >
            <Ionicons name="notifications-outline" size={20} color={c.ink} />
            {unreadCount > 0 && (
              // Count, not a plain dot: "you have something" is less useful
              // than "you have three", and 9+ keeps the badge circular.
              <View className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-accent items-center justify-center border-2 border-hairline">
                <Text className="text-on-accent text-[9px] font-bold">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* Circular Progress & Metrics Card */}
        <View className="bg-surface border border-hairline rounded-2xl p-5 mt-5 flex-row items-center justify-between">
          <View className="flex-1 pr-4">
            <Text className="text-ink-muted text-xs font-bold uppercase tracking-wider">Overall Academic Standing</Text>
            <Text className="text-ink text-xl font-extrabold font-sans mt-1.5">
              {standingLabel(overallGrade)}
            </Text>
            <Text className="text-ink-faint text-xs mt-1">
              {attendanceRate != null
                ? `Class Attendance Average is at ${attendanceRate}%.`
                : 'No attendance recorded yet.'}
            </Text>
          </View>

          {/* Animated Circular SVG */}
          <View className="items-center justify-center relative">
            <Svg width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`}>
              <Circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                stroke={c.track}
                strokeWidth={strokeWidth}
                fill="none"
              />
              <Circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                stroke="#6366f1"
                strokeWidth={strokeWidth}
                fill="none"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              />
            </Svg>
            <View className="absolute items-center justify-center">
              <Text className="text-ink text-lg font-black">
                {overallGrade != null ? (ringRatio != null ? `${overallGrade}%` : overallGrade) : "—"}
              </Text>
              <Text className="text-ink-faint text-[9px] uppercase font-bold tracking-widest mt-0.5">Average</Text>
            </View>
          </View>
        </View>

        {/* Consent Alert Banner (Conditional). Above the lists: it is the one
            thing on this screen that waits on the student. */}
        {pendingGuardians.map((link) => (
          <View key={link.link_id} className="bg-amber-950/20 border border-amber-900/30 rounded-xl p-4 mt-4">
            <View className="flex-row items-center mb-2">
              <Ionicons name="shield-checkmark-outline" size={15} color={c.warning} style={{ marginRight: 6 }} />
              <Text className="text-warning text-xs font-extrabold uppercase tracking-wider">
                Consent Request (RA 10173)
              </Text>
            </View>
            <Text className="text-ink-soft text-xs leading-normal mb-4">
              <Text className="font-semibold text-ink-soft">
                {link.guardian_name || link.guardian_email || 'A guardian'}
              </Text>{' '}
              is requesting access to view your academic record. You can choose exactly what they
              see in Profile afterwards.
            </Text>
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => handleConsentAction(link, true)}
                disabled={consentBusy === link.link_id}
                className="flex-1 bg-success py-3 rounded-xl items-center"
              >
                {consentBusy === link.link_id ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text className="text-on-accent text-xs font-bold">Approve Access</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleConsentAction(link, false)}
                disabled={consentBusy === link.link_id}
                className="flex-1 bg-surface border border-red-900/40 py-3 rounded-xl items-center"
              >
                <Text className="text-danger text-xs font-bold">Decline</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        {/* Remediation Alert Banner (Conditional) */}
        {activeRemediations.length > 0 && (
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => router.push('/student/remediation')}
            className="bg-indigo-950/20 border border-accent/30 rounded-xl p-4 mt-4 flex-row items-center justify-between"
          >
            <View className="flex-1 pr-3">
              <View className="flex-row items-center mb-1">
                <Ionicons name="sparkles-outline" size={14} color={c.accentText} style={{ marginRight: 6 }} />
                <Text className="text-accent-text text-xs font-bold uppercase tracking-wider">
                  Adaptive Review Assigned
                </Text>
              </View>
              <Text className="text-ink-soft text-xs leading-relaxed">
                We&apos;ve flagged some learning gaps in <Text className="font-semibold text-ink">{activeRemediations[0].topic}</Text>. Open your Custom Study Guide now.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={c.ink} />
          </TouchableOpacity>
        )}

        {/* Projected Academic Standing (Early-Warning Model). One grouped
            list, one row per class; each row opens to its full explanation. */}
        {profile?.id && (
          <View key="projected-standing-wrapper">
            <SectionHeader title="Projected Standing" />
            {forecasts == null ? (
              <Text className="text-ink-faint text-xs">Loading your class evidence…</Text>
            ) : forecasts.length > 0 ? (
              <View className="bg-surface border border-hairline rounded-xl overflow-hidden">
                {/* -1 tucks the last row's divider under the container edge. */}
                <View style={{ marginBottom: -1 }}>
                  {visibleForecasts!.map((f) => (
                    <ClassStandingForecast
                      key={`${profile.id}-${f.classId}`}
                      label={classes.find((cl) => cl.id === f.classId)?.subject}
                      studentId={f.studentId}
                      grade={f.grade}
                      attendanceRate={f.attendanceRate}
                      quizAverage={f.quizAverage}
                      attendanceLog={f.attendanceLog}
                      attempts={f.attempts}
                      quizzes={f.quizzes}
                      assessments={f.assessments}
                      attemptedQuizIds={f.attemptedQuizIds}
                      excusedQuizIds={f.excusedQuizIds}
                    />
                  ))}
                </View>
                {forecasts.length > FORECAST_PREVIEW && (
                  <ShowAllToggle
                    expanded={showAllForecasts}
                    total={forecasts.length}
                    onPress={() => setShowAllForecasts((v) => !v)}
                  />
                )}
              </View>
            ) : null}
          </View>
        )}

        {/* Up Next -- quizzes and tasks across every class, as on the web
            dashboard: sections or a month calendar. */}
        {profile?.id && <UpNextPanel studentId={profile.id} reloadToken={upNextToken} />}

        {/* Classes Section Header */}
        <SectionHeader title={`My Active Classes (${classes.length})`} />

        {loading ? (
          <ActivityIndicator size="small" color="#6366f1" className="my-8" />
        ) : classes.length === 0 ? (
          <View className="bg-surface/40 border border-hairline rounded-xl p-6 items-center justify-center">
            <Text className="text-ink-faint text-sm font-semibold">Not enrolled in any classes yet.</Text>
            <Text className="text-ink-faint text-xs text-center mt-2 leading-relaxed">
              Ask your teacher to add your email address to the class section roster on the web portal.
            </Text>
          </View>
        ) : (
          <View className="bg-surface border border-hairline rounded-xl overflow-hidden">
            <View style={{ marginBottom: -1 }}>
              {visibleClasses.map((cls) => (
                <TouchableOpacity
                  key={cls.id}
                  onPress={() => router.push(`/student/class/${cls.id}`)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  className="flex-row items-center px-4 py-3 border-b border-hairline"
                >
                  <View className="flex-1 pr-3">
                    <Text
                      className="text-accent-text text-[11px] font-semibold uppercase tracking-wider"
                      numberOfLines={1}
                    >
                      {[cls.grade_level, cls.section].filter(Boolean).join(" · ") || "Class"}
                    </Text>
                    <Text className="text-ink text-[15px] font-semibold font-sans mt-0.5" numberOfLines={1}>
                      {cls.subject}
                    </Text>
                    <Text className="text-ink-muted text-xs mt-0.5" numberOfLines={1}>
                      Instructor: {cls.teacher_name}
                    </Text>
                  </View>
                  {cls.school_year ? (
                    <Text className="text-ink-faint text-[11px] font-medium mr-2">{cls.school_year}</Text>
                  ) : null}
                  <Ionicons name="chevron-forward" size={16} color={c.inkFaint} />
                </TouchableOpacity>
              ))}
            </View>
            {classes.length > CLASS_PREVIEW && (
              <ShowAllToggle
                expanded={showAllClasses}
                total={classes.length}
                onPress={() => setShowAllClasses((v) => !v)}
              />
            )}
          </View>
        )}

      </ScrollView>
    </SafeAreaView>
  );
}
