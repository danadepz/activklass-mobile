/**
 * A student's grade and attendance contests, as the class screen shows them.
 *
 * One contest per score and one per attendance day: the document id is
 * `{classId}_{assessmentId|date}_{studentId}` (the web's convention), and the
 * rules let a student CREATE it but never update it -- only the teacher
 * resolves it. So once a contest exists the item shows its status (pending,
 * approved, or rejected with the teacher's note) in place of the Contest
 * button, exactly as activklass-web does. Writing the same id again was a
 * refused update, which reached the student as "Missing or insufficient
 * permissions".
 */

export type ContestStatus = 'pending' | 'approved' | 'rejected';

export interface Contest {
  id: string;
  class_id?: string;
  student_id?: string;
  assessment_id?: string;
  date?: string;
  status?: ContestStatus | string;
  reason?: string;
  excuse_url?: string | null;
  resolution_note?: string | null;
  [key: string]: unknown;
}

export const CONTEST_LABEL: Record<ContestStatus, string> = {
  pending: 'Contest pending',
  approved: 'Contest approved',
  rejected: 'Contest rejected',
};

export function contestLabel(status: unknown): string {
  return CONTEST_LABEL[status as ContestStatus] ?? CONTEST_LABEL.pending;
}

/** This class's contests, keyed by the field that names the item. */
export function contestsByItem(
  contests: Contest[],
  classId: string,
  key: 'assessment_id' | 'date',
): Record<string, Contest> {
  const byItem: Record<string, Contest> = {};
  for (const c of contests) {
    const item = c[key];
    if (c.class_id === classId && typeof item === 'string' && item) byItem[item] = c;
  }
  return byItem;
}

/** A score can be contested when it has been graded or marked missing (the web's rule). */
export function canContestScore(assessment: { status?: string } | null | undefined): boolean {
  return assessment?.status === 'graded' || assessment?.status === 'missing';
}

export const ALREADY_CONTESTED =
  'You have already contested this. Your teacher reviews each contest once, and the result shows on the item.';

/**
 * What the form says when filing fails. A refused write here almost always
 * means the item was already contested (the create rule refuses an existing
 * document), so it says that instead of the database's own wording.
 */
export function contestFilingError(err: unknown, fallback: string): string {
  const code = (err as { code?: string } | null)?.code ?? '';
  const message = (err as { message?: string } | null)?.message ?? '';
  if (code === 'permission-denied' || /permission/i.test(message)) {
    return ALREADY_CONTESTED;
  }
  return fallback;
}
