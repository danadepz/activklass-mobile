import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { api, errorMessage } from '../lib/api';
import {
  STAGE_LABELS,
  READING_STAGES,
  StageProgress,
  StageId,
  assessmentView,
  contentBlocks,
  isAssessmentStage,
  stageQuizId,
  STAGE_PASS_PERCENT,
} from '../lib/remediationStages';

interface Props {
  assignment: { id: string; class_id: string } & Record<string, unknown>;
  /** The server's progress payload; `null` while loading, `{ error }` when it failed. */
  progress: StageProgress | { error: true } | null | undefined;
  /** The current stage's quiz as the server served it, when the stage is an assessment. */
  quizzes: ({ id: string; status?: string } & Record<string, unknown>)[];
  attemptsByQuiz: Record<string, any[]>;
  studentId: string;
  onProgressChanged: () => void | Promise<void>;
  onStartAssessment: (quizId: string, stage: StageId) => void;
}

/**
 * The five learning stages of a progressive remediation, as the web shows them:
 * a strip of Stage 1-5 with Complete / Current / Locked, then the current
 * stage's content with Mark Stage Complete (reading stages) or the assessment
 * (practice and reassessment stages).
 */
export default function RemediationStages({
  assignment,
  progress,
  quizzes,
  attemptsByQuiz,
  studentId,
  onProgressChanged,
  onStartAssessment,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!progress || 'error' in progress) {
    return (
      <View className="border border-dashed border-hairline rounded-xl p-3.5 bg-sunken/40">
        <Text className="text-ink-faint text-xs leading-relaxed">
          Your stage progress could not be loaded. Pull down to refresh, or ask your teacher for help.
        </Text>
      </View>
    );
  }

  const current = progress.current_stage;
  const content = progress.content?.trim() ?? '';
  const blocks = contentBlocks(content);

  async function acknowledge() {
    if (current === 'complete') return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/remediations/${encodeURIComponent(assignment.id)}/acknowledge`, {
        method: 'POST',
        body: { stage: current },
      });
      await onProgressChanged();
    } catch (err) {
      setError(errorMessage(err, 'This stage could not be saved. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }

  const quizId = current === 'complete' ? null : stageQuizId(assignment, current);
  const quiz = quizId ? quizzes.find((q) => q.id === quizId) : undefined;
  const view = current !== 'complete' && isAssessmentStage(current)
    ? assessmentView({
        assignmentId: assignment.id,
        stage: current,
        quiz,
        attempts: quizId ? attemptsByQuiz[quizId] ?? [] : [],
        studentId,
      })
    : null;

  return (
    <View accessibilityLabel="Learning stage progress">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-4 -mx-1">
        {progress.stages.map((stage, index) => {
          const isCurrent = stage.status === 'current';
          return (
            <View
              key={stage.id}
              testID={`stage-${stage.id}`}
              className={`w-32 mx-1 rounded-xl border px-3 py-2.5 ${
                isCurrent ? 'border-accent/50 bg-accent/10' : 'border-hairline bg-surface'
              }`}
            >
              <Text className="text-ink-faint text-[9px] font-bold uppercase tracking-wider">
                Stage {index + 1}
              </Text>
              <Text
                className={`text-xs font-bold mt-0.5 ${stage.status === 'locked' ? 'text-ink-faint' : 'text-ink'}`}
                numberOfLines={2}
              >
                {STAGE_LABELS[stage.id]}
              </Text>
              <Text
                className={`text-[10px] mt-0.5 ${
                  stage.status === 'complete'
                    ? 'text-emerald-500'
                    : isCurrent
                    ? 'text-accent-text font-semibold'
                    : 'text-ink-faint'
                }`}
              >
                {stage.status === 'complete' ? 'Complete' : isCurrent ? 'Current' : 'Locked'}
              </Text>
            </View>
          );
        })}
      </ScrollView>

      {current === 'complete' ? (
        <View className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4">
          <Text className="text-emerald-500 text-xs font-semibold leading-relaxed">
            You completed all five learning stages. Your official grades were not changed by this work.
          </Text>
        </View>
      ) : (
        <View className="bg-surface border border-hairline rounded-2xl p-4">
          <Text className="text-ink-muted text-[10px] font-bold uppercase tracking-wider mb-2">
            {STAGE_LABELS[current]}
          </Text>

          {blocks.length ? (
            <View className="mb-3">
              {blocks.map((block, i) =>
                block.kind === 'heading' ? (
                  <Text key={i} className="text-ink text-sm font-bold mt-3 mb-1">
                    {block.text}
                  </Text>
                ) : block.kind === 'bullet' ? (
                  <View key={i} className="flex-row items-start gap-2 mb-1">
                    <Text className="text-ink-soft text-xs leading-relaxed">{block.marker}</Text>
                    <Text className="text-ink-soft text-xs leading-relaxed flex-1">{block.text}</Text>
                  </View>
                ) : (
                  <Text key={i} className="text-ink-soft text-xs leading-relaxed mb-2">
                    {block.text}
                  </Text>
                ),
              )}
            </View>
          ) : (
            <Text className="text-ink-faint text-xs mb-3">
              Your teacher is preparing this stage. Check back later.
            </Text>
          )}

          {READING_STAGES.includes(current) ? (
            <TouchableOpacity
              activeOpacity={0.8}
              accessibilityRole="button"
              disabled={busy || !content}
              onPress={acknowledge}
              className={`bg-accent self-start px-4 py-2.5 rounded-xl ${busy || !content ? 'opacity-50' : ''}`}
            >
              <Text className="text-on-accent text-xs font-bold">
                {busy ? 'Saving…' : 'Mark Stage Complete'}
              </Text>
            </TouchableOpacity>
          ) : view ? (
            <View className="gap-2">
              {view.waitingForGrading && (
                <Text className="text-ink-muted text-[11px] leading-relaxed">
                  Your work is waiting for teacher grading. It will not count as a pass until finalized.
                </Text>
              )}
              {view.belowPass && (
                <Text className="text-amber-500 text-[11px] leading-relaxed">
                  Your latest score is {view.latestPercent}%. A score of at least {STAGE_PASS_PERCENT}% is needed to
                  continue. Continue this stage and ask your teacher for more attempts when the allowance is used.
                </Text>
              )}
              {!view.available && (
                <Text className="text-ink-muted text-[11px] leading-relaxed">
                  The assessment is not available yet. Your teacher must review and publish it.
                </Text>
              )}
              {view.outOfAttempts && (
                <Text className="text-ink-muted text-[11px] leading-relaxed">
                  You have used the available attempts for this stage. Ask your teacher for further support or another
                  attempt.
                </Text>
              )}
              {view.canTake && quizId && (
                <TouchableOpacity
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  onPress={() => onStartAssessment(quizId, current)}
                  className="bg-accent self-start px-4 py-2.5 rounded-xl"
                >
                  <Text className="text-on-accent text-xs font-bold">{view.label}</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null}

          {error && <Text className="text-rose-500 text-[11px] mt-2">{error}</Text>}
        </View>
      )}
    </View>
  );
}
