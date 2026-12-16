/**
 * The Firestore half of an attempt's life: opening one, keeping it, closing it.
 *
 * Port of activklass-web src/hooks/useAttemptSession.js. Both clients write
 * into the same `quiz_attempts` documents, so the field names and the shape of
 * a reopen or an away-event have to match exactly -- a teacher's screen reads
 * them without knowing which app produced them.
 *
 * The shape change: an attempt used to be created at *submit* time in one
 * `addDoc`. It is now created when Start is pressed, as `in_progress`, and
 * updated on submit. That is what makes a timed quiz timed -- the deadline
 * comes from a server-stamped `started_at`, so leaving the app no longer hands
 * back the full clock.
 *
 * firestore.rules was widened to match, narrowly: a student may update their
 * own attempt only while it is still `in_progress`, and may not change
 * `student_id`, `quiz_id` or `started_at`.
 *
 * T-208 (audit F-06): that same rule now also requires the attempt to STAY
 * `in_progress` through any client-written update, so finishing one is no
 * longer a direct write -- see finishAttempt() below.
 */
import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { api } from './api';
import { DEVICE_KIND, getDeviceId } from './deviceId';
import { FOCUS_EVENT_CAP, expiryFrom, type FocusEvent } from './quizAttempts';

/**
 * T-259: a password quiz is unlocked by the server before any attempt exists.
 * The quiz document carries only `password_required`; the password is checked
 * by Flask, which writes the pass the attempt rule reads. A wrong password
 * throws here, so `start` never runs. Same order as the web's unlockThenStart.
 *
 * `needsPassword` is false when the student already holds a pass that still
 * counts (GET /api/quizzes/{id}/pass). On a quiz that asks on every attempt the
 * server answers with the one `attempt_id` this pass opens, handed to `start`.
 */
export async function unlockThenStart<T>({
  quiz,
  classId,
  password,
  start,
  needsPassword = quiz.password_required === true,
}: {
  quiz: { id: string; password_required?: boolean };
  classId?: string | null;
  password: string;
  start: (opts: { attemptId: string | null }) => Promise<T>;
  needsPassword?: boolean;
}): Promise<T> {
  if (needsPassword) {
    const res = await api<{ attempt_id?: string | null }>(`/api/quizzes/${quiz.id}/unlock`, { method: 'POST', body: { password, class_id: classId } });
    return start({ attemptId: res?.attempt_id ?? null });
  }
  return start({ attemptId: null });
}

export const PASSWORD_CLOSED_MESSAGE = 'Password entry for this quiz has closed. Ask your teacher.';
export const PASSWORD_AGAIN_MESSAGE = 'The quiz could not start. Enter the password again.';

/**
 * Whether a failed Start should ask for the password again: the database
 * refused the attempt on a password quiz, so the pass it needs did not count
 * (the teacher changed the password, or it was entered for another attempt).
 * A refusal from the unlock itself carries the server's own message. The rules
 * refuse an attempt for other reasons too (dropped from the class, an attempt
 * already at that id), so `pass` -- GET /pass, read again after the refusal --
 * must still say the password is needed; anything else is a plain start error.
 * Same rule as the web's startNeedsPasswordAgain.
 */
export function startNeedsPasswordAgain(
  quiz: { password_required?: boolean } | null | undefined,
  err: unknown,
  pass?: { needs_password?: boolean } | null,
): boolean {
  return quiz?.password_required === true
    && (err as { code?: string } | null)?.code === 'permission-denied'
    && pass?.needs_password === true;
}

/**
 * Open an attempt and return it.
 *
 * Two writes and a read, once per sitting. The read is the point: a server
 * timestamp cannot be read back from the value you just wrote, so the document
 * is created, read, and then stamped with a deadline derived from the time the
 * *server* recorded. Computing it from `Date.now()` on the device would let a
 * phone with a wound-back clock award itself extra time on every attempt.
 */
export async function startAttempt({
  quiz,
  classId,
  studentId,
  questions,
  attemptNumber,
  remediationContext = null,
  attemptId = null,
}: {
  quiz: any;
  classId?: string | null;
  studentId: string;
  questions: { id: string }[];
  attemptNumber: number;
  remediationContext?: { assignment_id: string; stage: string } | null;
  /** From the password unlock on a quiz that asks every attempt: the only id the rules accept. */
  attemptId?: string | null;
}) {
  // Keep the class the student actually launched from. Array order is not
  // enrollment or launch context: a shared quiz may list another class first.
  // Legacy scalar-only quizzes have one unambiguous assignment.
  const assignedClasses: string[] = Array.isArray(quiz.class_ids)
    ? quiz.class_ids.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
    : quiz.class_id ? [quiz.class_id] : [];
  const attemptClassId = classId ?? (Array.isArray(quiz.class_ids) ? null : quiz.class_id);
  if (!attemptClassId || !assignedClasses.includes(attemptClassId)) {
    throw new Error('Open this quiz from its assigned class before starting.');
  }
  // Fail before writing a broken attempt if enrollment was removed. This is
  // a client consistency check, not an authorization boundary: the review
  // endpoint still independently enforces enrollment and tenant isolation.
  const classSnap = await getDoc(doc(db, 'classes', attemptClassId));
  if (!classSnap.exists() || !classSnap.data()?.student_ids?.includes(studentId)) {
    throw new Error('You are not enrolled in this quiz class.');
  }
  const attemptData = {
    quiz_id: quiz.id,
    class_id: attemptClassId,
    student_id: studentId,
    module_id: quiz.module_id ?? null,
    attempt_number: attemptNumber,
    question_ids: questions.map((q) => q.id),
    status: 'in_progress',
    started_at: serverTimestamp(),
    reopen_count: 0,
    focus_events: [],
    focus_events_dropped: 0,
    // One device per sitting (attemptOnOtherDevice): this phone is the only
    // device that may continue the attempt. Frozen by the rules.
    device_id: await getDeviceId(),
    device_kind: DEVICE_KIND,
    ...(remediationContext ? { remediation_context_request: remediationContext } : {}),
  };
  let ref;
  if (attemptId) {
    ref = doc(db, 'quiz_attempts', attemptId);
    await setDoc(ref, attemptData);
  } else {
    ref = await addDoc(collection(db, 'quiz_attempts'), attemptData);
  }

  const snap = await getDoc(ref);
  const startedAtMs = snap.data()?.started_at?.toMillis?.() ?? Date.now();
  const expiresAtMs = expiryFrom(startedAtMs, quiz.time_limit_minutes ?? quiz.time_limit ?? null);
  if (expiresAtMs) await updateDoc(ref, { expires_at_ms: expiresAtMs });

  return { id: attemptId ?? ref.id, ...snap.data(), expires_at_ms: expiresAtMs ?? null } as any;
}

/**
 * Note that the student came back to an attempt they had left.
 *
 * Counted, not punished. A dropped connection, a flat battery and a deliberate
 * walk-away are indistinguishable from here.
 */
export function recordReopen(
  attemptId: string,
  { questionIndex = null, remainingSeconds = null }: { questionIndex?: number | null; remainingSeconds?: number | null } = {},
) {
  return updateDoc(doc(db, 'quiz_attempts', attemptId), {
    reopen_count: increment(1),
    last_reopened_at: serverTimestamp(),
    reopens: arrayUnion({
      at: new Date().toISOString(),
      question_index: questionIndex,
      remaining_seconds: remainingSeconds,
    }),
  });
}

/**
 * Record one away-and-back: the student left this app and returned.
 *
 * Past the cap the event is counted instead of stored -- an attempt where
 * someone toggled away two hundred times is fully described by "200 times",
 * and an unbounded array on a document every teacher view reads is a cost with
 * no reader.
 *
 * Fire-and-forget by design: the student is mid-quiz, and a failed write here
 * must never interrupt them or lose an answer.
 */
export function recordFocusEvent(attemptId: string, event: FocusEvent, storedCount = 0) {
  const ref = doc(db, 'quiz_attempts', attemptId);
  if (storedCount >= FOCUS_EVENT_CAP) {
    return updateDoc(ref, { focus_events_dropped: increment(1) });
  }
  return updateDoc(ref, { focus_events: arrayUnion(event) });
}

/**
 * Close the attempt with its marks.
 *
 * `expired` records that the clock ran out rather than the student pressing
 * Submit. Both produce a real, graded attempt; a teacher looking at a low score
 * should be able to see which happened.
 *
 * T-208 (audit F-06): this used to grade the attempt client-side
 * (src/lib/quizGrading's gradeQuiz) and write the result straight to
 * Firestore -- nothing stopped a student submitting any score they liked.
 * It now POSTs the raw answers to the server, which re-reads the quiz's
 * own answer key through the Admin SDK and grades authoritatively
 * (app/services/quiz_attempt_grading.py in activklass-backend);
 * firestore.rules refuses a direct client write that tries to finish the
 * attempt itself, so this endpoint is now the only path. Ported from
 * activklass-web's useAttemptSession.js -- same endpoint, same body shape.
 */
export function finishAttempt(
  attemptId: string,
  { answers, expired = false }: { answers: Record<string, any>; expired?: boolean },
) {
  return api(`/quiz_attempts/${attemptId}/submit`, {
    method: 'POST',
    body: { answers, expired },
  });
}

/**
 * Bank the answers so far WITHOUT finishing the attempt.
 *
 * Until this existed, no answer reached Firestore until submit. The attempt
 * document recorded expires_at_ms, reopen_count and focus_events -- it knew
 * the student had left, and not one thing they had written. An OS low-memory
 * kill, an incoming call or a flat battery cost them everything typed so far,
 * while the deadline, anchored to the server clock, kept running.
 *
 * Deliberately does NOT touch status, score or submitted_at. This is a draft,
 * not a submission: an attempt saved this way is still in_progress and still
 * the student's to finish. finishAttempt overwrites `answers` with the final
 * set, so a save that lands late cannot resurrect a stale one.
 *
 * Best effort by design -- every caller swallows the rejection. A failed
 * background save must never interrupt someone mid-exam.
 */
export function saveAnswers(attemptId: string, answers: Record<string, any>) {
  return updateDoc(doc(db, 'quiz_attempts', attemptId), {
    answers,
    answers_saved_at: serverTimestamp(),
  });
}

/**
 * End an attempt the student never submitted.
 *
 * Teacher-side; ported so the two apps write the same shape if a teacher tool
 * ever lands on the phone. Marked, not deleted: the reopen history and the
 * away-events on this document are the only explanation anyone will have for
 * why the sitting was abandoned.
 */
export function discardAttempt(
  attemptId: string,
  { teacherId, reason = null }: { teacherId?: string | null; reason?: string | null } = {},
) {
  return updateDoc(doc(db, 'quiz_attempts', attemptId), {
    status: 'discarded',
    discarded_at: serverTimestamp(),
    discarded_by: teacherId ?? null,
    discard_reason: reason,
  });
}
