/**
 * Five-stage remediation, student side -- the mobile half of the web's
 * ProgressiveStages (activklass-web/src/routes/student/remediation.jsx).
 *
 * An assignment with `progression_version === 1` is not the old single-quiz
 * review guide: the server decides which of five stages is unlocked
 * (POST /api/remediations/{id}/progress) and hands over only that stage's
 * content. Concept Review and Worked Example are read and acknowledged; the
 * last three are assessments served through /api/remediations/assessment-content
 * and must be started with a remediation context, or the server refuses the
 * submission. Nothing here decides a pass -- the server does, from graded
 * attempts -- this file only shapes what the screen shows.
 */
import { attemptsAllowedFor, finishedAttempts, openAttempt } from './quizAttempts';

export type StageId =
  | 'concept_review'
  | 'worked_example'
  | 'guided_practice'
  | 'independent_practice'
  | 'reassessment';

export type StageStatus = 'complete' | 'current' | 'locked';

export interface StageProgress {
  current_stage: StageId | 'complete';
  stages: { id: StageId; status: StageStatus }[];
  content: string | null;
}

export const STAGE_LABELS: Record<StageId, string> = {
  concept_review: 'Concept Review',
  worked_example: 'Worked Example',
  guided_practice: 'Guided Practice',
  independent_practice: 'Independent Practice',
  reassessment: 'Reassessment',
};

/** The two reading stages a student marks complete themselves. */
export const READING_STAGES: readonly StageId[] = ['concept_review', 'worked_example'];

/** The three stages that are a quiz, and the assignment field holding each one's id. */
export const STAGE_QUIZ_FIELD: Partial<Record<StageId, string>> = {
  guided_practice: 'guided_practice_quiz_id',
  independent_practice: 'independent_practice_quiz_id',
  reassessment: 'recommended_quiz_id',
};

/** The score the server needs before an assessment stage unlocks the next one. */
export const STAGE_PASS_PERCENT = 75;

/** Every stage name the quiz player may be opened with, `legacy` included. */
export const REMEDIATION_QUIZ_STAGES: readonly string[] = [
  'legacy',
  'guided_practice',
  'independent_practice',
  'reassessment',
];

export function isProgressive(assignment: { progression_version?: number | null } | null | undefined): boolean {
  return assignment?.progression_version === 1;
}

export function isAssessmentStage(stage: string | null | undefined): stage is StageId {
  return !!stage && stage in STAGE_QUIZ_FIELD;
}

export function stageQuizId(assignment: Record<string, unknown>, stage: string | null | undefined): string | null {
  if (!isAssessmentStage(stage)) return null;
  const id = assignment[STAGE_QUIZ_FIELD[stage] as string];
  return typeof id === 'string' && id ? id : null;
}

/** The stage an attempt was taken for, wherever the server or the client recorded it. */
export function attemptRemediationStage(attempt: Record<string, any> | null | undefined): string | null {
  const stage = attempt?.remediation_context?.stage
    ?? attempt?.remediation_context_request?.stage
    ?? attempt?.remediation_stage;
  return typeof stage === 'string' && stage ? stage : null;
}

interface StageAttempt {
  id?: string;
  status?: string;
  total_score?: unknown;
  total_possible?: unknown;
  has_essays_pending?: boolean;
  submitted_at?: { seconds?: number } | null;
  remediation_context?: { assignment_id?: string; stage?: string } | null;
  [key: string]: unknown;
}

export interface AssessmentView {
  latestPercent: number | null;
  waitingForGrading: boolean;
  belowPass: boolean;
  available: boolean;
  outOfAttempts: boolean;
  canTake: boolean;
  live: boolean;
  label: 'Resume Assessment' | 'Try Again' | 'Start Assessment';
}

function isFinal(attempt: StageAttempt | undefined): boolean {
  return attempt?.status === 'graded' && !attempt.has_essays_pending && Number(attempt.total_possible) > 0;
}

/**
 * What the assessment box says for the current stage. Only attempts taken for
 * THIS assignment and THIS stage count -- the same filter the web uses, and the
 * one the server applies when it decides a pass.
 */
export function assessmentView({
  assignmentId,
  stage,
  quiz,
  attempts,
  studentId,
}: {
  assignmentId: string;
  stage: StageId;
  quiz: ({ status?: string } & Record<string, unknown>) | null | undefined;
  attempts: StageAttempt[];
  studentId: string;
}): AssessmentView {
  const mine = attempts.filter(
    (a) => a.remediation_context?.assignment_id === assignmentId && a.remediation_context?.stage === stage,
  );
  const latest = [...mine].sort((a, b) => (b.submitted_at?.seconds ?? 0) - (a.submitted_at?.seconds ?? 0))[0];
  const latestPercent = isFinal(latest)
    ? Math.round((Number(latest!.total_score) / Number(latest!.total_possible)) * 100)
    : null;
  const live = !!openAttempt(mine as any);
  const allowed = quiz ? attemptsAllowedFor(quiz as any, studentId) : 0;
  const used = quiz ? finishedAttempts(mine as any).length : 0;
  const available = quiz?.status === 'published';
  const canTake = available && (live || used < allowed);
  const finalized = mine.filter(isFinal).length;
  return {
    latestPercent,
    waitingForGrading: latest?.status === 'submitted',
    belowPass: latestPercent != null && latestPercent < STAGE_PASS_PERCENT,
    available,
    outOfAttempts: available && !canTake,
    canTake,
    live,
    label: live ? 'Resume Assessment' : finalized ? 'Try Again' : 'Start Assessment',
  };
}

export interface ContentBlock {
  kind: 'heading' | 'bullet' | 'paragraph';
  text: string;
  /** For a bullet: '•', or the list number as written ('2.'). */
  marker?: string;
}

function inline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/**
 * Stage content is teacher-approved markdown. The app has no markdown
 * renderer, so it is split into the three shapes the stage text actually uses
 * -- headings, bullets and paragraphs -- and each is drawn natively. Lines of
 * one paragraph are joined; a blank line or a new block ends it.
 */
export function contentBlocks(markdown: string | null | undefined): ContentBlock[] {
  if (!markdown) return [];
  const blocks: ContentBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    const text = inline(paragraph.join(' '));
    if (text) blocks.push({ kind: 'paragraph', text });
    paragraph = [];
  };
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line || /^```/.test(line) || /^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flush();
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const bullet = /^([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const text = inline(heading[1]);
      if (text) blocks.push({ kind: 'heading', text });
    } else if (bullet) {
      flush();
      const text = inline(bullet[2]);
      const marker = /^\d/.test(bullet[1]) ? bullet[1].replace(')', '.') : '•';
      if (text) blocks.push({ kind: 'bullet', text, marker });
    } else {
      paragraph.push(line.replace(/^>\s?/, ''));
    }
  }
  flush();
  return blocks;
}
