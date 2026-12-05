import React, { useEffect, useState, useMemo } from 'react';
import { View, Text, ActivityIndicator, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { predictRisk, riskReasons, READABLE_FEATURE, RiskResult } from '../lib/risk';
import {
  attendanceTrendFromLog,
  missedQuizCountsIfKnown,
  missingRate,
  missingWorkCountsFromEntry,
  quizDueDates,
  quizTrendFromAttempts,
} from '../lib/riskSignals';
import { useThemeColors } from '../theme';

interface ClassStandingForecastProps {
  studentId?: string;
  grade?: number | null;
  attendanceRate?: number | null;
  quizAverage?: number | null;
  attendanceLog?: any[];
  attempts?: any[];
  assessments?: any[];
  quizzes?: any[];
  attemptedQuizIds?: Set<string>;
  /** The student's officially excused quizzes in this class (A4). undefined =
   *  unknown (read failed or not loaded), which withholds the missing-work rate
   *  whenever a closed quiz was expected; an empty Set = known none. */
  excusedQuizIds?: Set<string>;
  /** Which class this forecast is for, when several are shown together. */
  label?: string;
}

interface RowProps {
  title: string;
  summary: string;
  /** Verdict pill. Only a scored projection has one. */
  badge?: { text: string; tone: 'warn' | 'ok' };
  /** Shown at the right instead of the chevron (the loading spinner). */
  trailing?: React.ReactNode;
  /** The full explanation. Omitted = the row does not expand. */
  children?: React.ReactNode;
}

/**
 * One class's projection as a single list row: class name, a one-line status
 * and, for a scored projection, its verdict. Everything else -- the full
 * explanation, the indicators still needed, what is driving the result --
 * opens under it on tap. The dashboard stacks one per class, so ten classes
 * with the full text each made the screen several thousand pixels long.
 */
function ForecastRow({ title, summary, badge, trailing, children }: RowProps) {
  const c = useThemeColors();
  const [expanded, setExpanded] = useState(false);
  const expandable = children != null;

  const head = (
    <>
      <View className="flex-1 pr-3">
        <Text className="text-ink text-sm font-semibold" numberOfLines={1}>{title}</Text>
        <Text className="text-ink-muted text-xs mt-0.5 leading-snug" numberOfLines={2}>{summary}</Text>
      </View>
      {badge && (
        <View
          className={`px-2 py-0.5 rounded-md mr-2 ${
            badge.tone === 'warn' ? 'bg-amber-500/10' : 'bg-emerald-500/10'
          }`}
        >
          <Text
            className={`text-[11px] font-semibold ${
              badge.tone === 'warn' ? 'text-amber-500' : 'text-emerald-500'
            }`}
          >
            {badge.text}
          </Text>
        </View>
      )}
      {trailing ??
        (expandable && (
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={c.inkFaint} />
        ))}
    </>
  );

  return (
    <View className="border-b border-hairline">
      {expandable ? (
        <TouchableOpacity
          onPress={() => setExpanded((v) => !v)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityHint={expanded ? 'Hides the details' : 'Shows the details'}
          className="flex-row items-center px-4 py-3 min-h-[56px]"
        >
          {head}
        </TouchableOpacity>
      ) : (
        <View className="flex-row items-center px-4 py-3 min-h-[56px]">{head}</View>
      )}
      {expandable && expanded && <View className="px-4 pb-4">{children}</View>}
    </View>
  );
}

export default function ClassStandingForecast({
  studentId,
  grade,
  attendanceRate,
  quizAverage,
  attendanceLog,
  attempts,
  assessments,
  quizzes,
  attemptedQuizIds,
  excusedQuizIds,
  label,
}: ClassStandingForecastProps) {
  // The dashboard heads the whole list "Projected Standing", so each row only
  // needs its class name.
  const title = label ?? 'Projected Standing';
  const c = useThemeColors();
  const [data, setData] = useState<RiskResult | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(studentId));
  const [error, setError] = useState(false);

  const indicators = useMemo(() => {
    // undefined when the quiz half is unknown (a failed read): the missing-work
    // rate is then withheld, never "nothing missed" or "everything missed".
    const quizWork = missedQuizCountsIfKnown(quizzes, attemptedQuizIds, studentId ?? '', excusedQuizIds);
    return {
      attendanceRate: attendanceRate ?? undefined,
      priorAverageGrade: grade ?? undefined,
      quizAverage: quizAverage ?? undefined,
      // Held sessions only, as the model's rate and the teacher panel (web
      // parity): a cancelled or moved-away day's mark never counts. A day with
      // no session_status is a legacy held day.
      attendanceTrend: attendanceTrendFromLog(attendanceLog?.filter((r) => (r?.session_status ?? 'held') === 'held')),
      quizTrend: quizTrendFromAttempts(attempts, quizDueDates(quizzes as any, assessments as any)),
      missingWorkRate: quizWork ? missingRate(missingWorkCountsFromEntry(assessments), quizWork) : undefined,
    };
  },
    [
      attendanceRate,
      grade,
      quizAverage,
      attendanceLog,
      attempts,
      assessments,
      quizzes,
      attemptedQuizIds,
      excusedQuizIds,
      studentId,
    ]
  );

  useEffect(() => {
    if (!studentId) {
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setError(false);

    predictRisk(indicators)
      .then((result) => {
        if (isMounted) {
          setData(result);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          // Silence beats a broken or alarming panel. A network failure should not
          // read to the student as an urgent risk warning.
          setError(true);
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [studentId, indicators]);

  if (loading) {
    return (
      <ForecastRow
        title={title}
        summary="Computing projection…"
        trailing={<ActivityIndicator size="small" color={c.accent} />}
      />
    );
  }

  if (error || !data) return null;

  if (data.status === 'insufficient_data') {
    const missing = (data.missing ?? []).map((feature) => READABLE_FEATURE[feature] ?? feature);
    return (
      <ForecastRow title={title} summary="Not enough recorded academic information yet">
        <Text className="text-ink-muted text-xs leading-relaxed">
          A risk estimate needs all six indicators, so none can be made for this class yet.
        </Text>
        {missing.length > 0 && (
          <View className="mt-2.5">
            <Text className="text-ink-soft text-xs font-semibold mb-1">Still needed</Text>
            {missing.map((m) => (
              <View key={m} className="flex-row items-start gap-2 mt-0.5">
                <Text className="text-ink-faint text-xs">•</Text>
                <Text className="text-ink-muted text-xs flex-1 leading-snug">{m}</Text>
              </View>
            ))}
          </View>
        )}
        <Text className="text-ink-faint text-[11px] mt-2.5">
          No risk score or on-track status is available.
        </Text>
      </ForecastRow>
    );
  }

  if (data.status === 'model_unavailable') {
    return <ForecastRow title={title} summary="The prediction service is unavailable right now." />;
  }

  const supplied = data.supplied ?? [];
  const lowCoverage = (data.coverage ?? 0) < 0.7;
  const reasons = riskReasons(data.signals);
  const isAtRisk = data.atRisk;

  return (
    <ForecastRow
      title={title}
      summary={
        isAtRisk
          ? 'There is still time to improve this.'
          : 'Keep going — attendance and quiz scores are what move this most.'
      }
      badge={isAtRisk ? { text: 'Needs attention', tone: 'warn' } : { text: 'On track', tone: 'ok' }}
    >
      <Text className="text-ink-muted text-xs leading-relaxed">
        A projection, not a grade. It looks at where your attendance and scores are heading, so it
        can change well before your grade does.
      </Text>

      {/* Actionable reasons */}
      {reasons.length > 0 && (
        <View className="mt-3">
          <Text className="text-ink-soft text-xs font-semibold mb-1">What’s driving this</Text>
          {reasons.map((reason, ri) => (
            <View key={ri} className="flex-row items-start gap-2 mt-0.5">
              <Text className="text-amber-500 text-xs">•</Text>
              <Text className="text-ink-muted text-xs flex-1 leading-snug">{reason}</Text>
            </View>
          ))}
          <Text className="text-ink-faint text-[11px] mt-2 leading-normal">
            Talking to your teacher about any one of these is a good next step.
          </Text>
        </View>
      )}

      {/* Basis indicators */}
      {supplied.length > 0 && (
        <Text className="text-ink-faint text-[11px] mt-3">
          Based on {supplied.map((f) => READABLE_FEATURE[f] ?? f).join(', ')}.
        </Text>
      )}

      {lowCoverage && (
        <Text className="text-ink-faint text-[11px] mt-1">
          Only part of your record is available, so treat this loosely.
        </Text>
      )}
    </ForecastRow>
  );
}
