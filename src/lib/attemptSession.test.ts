import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../config/firebase', () => ({ db: {} }));
vi.mock('./api', () => ({ api: vi.fn(async () => ({})) }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, collection, id) => ({ collection, id })),
  collection: vi.fn((_db, name) => name),
  addDoc: vi.fn(async () => ({ collection: 'quiz_attempts', id: 'attempt' })),
  setDoc: vi.fn(async () => {}),
  getDoc: vi.fn(),
  updateDoc: vi.fn(async () => {}),
  serverTimestamp: () => 'server-time',
  arrayUnion: vi.fn(), increment: vi.fn(),
}));
import { addDoc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { api } from './api';
import { PASSWORD_AGAIN_MESSAGE, finishAttempt, startAttempt, startNeedsPasswordAgain, unlockThenStart } from './attemptSession';

const input = {
  quiz: { id: 'quiz', class_ids: ['class-other', 'class-selected'] },
  classId: 'class-selected', studentId: 'student', questions: [{ id: 'q1' }], attemptNumber: 1,
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getDoc).mockImplementation(async (ref: any) => ({
    exists: () => true,
    data: () => ref.collection === 'classes'
      ? { student_ids: ['student'] }
      : { class_id: 'class-selected', started_at: { toMillis: () => 1000 } },
  } as any));
});

it('stores the actual selected class, never the first class in a shared quiz', async () => {
  await startAttempt(input);
  expect(getDoc).toHaveBeenCalledWith({ collection: 'classes', id: 'class-selected' });
  expect(addDoc).toHaveBeenCalledWith('quiz_attempts', expect.objectContaining({
    class_id: 'class-selected', quiz_id: 'quiz', student_id: 'student',
    status: 'in_progress', question_ids: ['q1'], started_at: 'server-time',
  }));
});

it('includes remediation context only when supplied by the assigned remediation entry point', async () => {
  await startAttempt({
    ...input,
    remediationContext: { assignment_id: 'plan-a__student', stage: 'legacy' },
  });
  expect(addDoc).toHaveBeenCalledWith('quiz_attempts', expect.objectContaining({
    remediation_context_request: { assignment_id: 'plan-a__student', stage: 'legacy' },
  }));
});

it('requires launch context even if only one array assignment exists', async () => {
  await expect(startAttempt({ ...input, classId: null, quiz: { id: 'quiz', class_ids: ['class-selected'] } }))
    .rejects.toThrow('assigned class');
  expect(addDoc).not.toHaveBeenCalled();
});

it('does not guess from the array when class context is missing', async () => {
  await expect(startAttempt({ ...input, classId: null })).rejects.toThrow('assigned class');
  expect(addDoc).not.toHaveBeenCalled();
});

it('rejects an arbitrary class even when the student is enrolled there', async () => {
  await expect(startAttempt({ ...input, classId: 'unassigned' })).rejects.toThrow('assigned class');
  expect(addDoc).not.toHaveBeenCalled();
});

it('canonical empty assignments override a stale legacy scalar', async () => {
  await expect(startAttempt({ ...input, quiz: { id: 'quiz', class_ids: [], class_id: 'class-selected' } }))
    .rejects.toThrow('assigned class');
  expect(addDoc).not.toHaveBeenCalled();
});

it('supports an unambiguous legacy scalar after checking enrollment', async () => {
  await startAttempt({ ...input, classId: null, quiz: { id: 'quiz', class_id: 'class-selected' } });
  expect(addDoc).toHaveBeenCalledWith('quiz_attempts', expect.objectContaining({ class_id: 'class-selected' }));
});

it.each([false, true])('refuses missing classes or missing enrollment before writing (exists=%s)', async (exists) => {
  vi.mocked(getDoc).mockResolvedValue({ exists: () => exists, data: () => ({ student_ids: ['someone-else'] }) } as any);
  await expect(startAttempt(input)).rejects.toThrow('not enrolled');
  expect(addDoc).not.toHaveBeenCalled();
});

it('does not write if the class cannot be read', async () => {
  vi.mocked(getDoc).mockRejectedValue(new Error('permission-denied'));
  await expect(startAttempt(input)).rejects.toThrow('permission-denied');
  expect(addDoc).not.toHaveBeenCalled();
});

it('preserves server-anchored timing and server-side submission without keys or client grades', async () => {
  await startAttempt({ ...input, quiz: { ...input.quiz, time_limit_minutes: 2 } });
  expect(updateDoc).toHaveBeenCalledWith(expect.anything(), { expires_at_ms: 121000 });
  const payload = vi.mocked(addDoc).mock.calls[0][1];
  expect(payload).not.toHaveProperty('score');
  expect(payload).not.toHaveProperty('answer_key');
  await finishAttempt('attempt', { answers: { q1: 'option' } });
  expect(api).toHaveBeenCalledWith('/quiz_attempts/attempt/submit', {
    method: 'POST', body: { answers: { q1: 'option' }, expired: false },
  });
});

// T-259: a wrong quiz password must never open an attempt.
it('unlockThenStart: a refused password never starts the attempt', async () => {
  vi.mocked(api).mockRejectedValueOnce(new Error("That password isn't right."));
  const start = vi.fn(async () => 'att');
  await expect(
    unlockThenStart({ quiz: { id: 'quiz-1', password_required: true }, classId: 'class-1', password: 'nope', start }),
  ).rejects.toThrow("isn't right");
  expect(start).not.toHaveBeenCalled();
  expect(api).toHaveBeenCalledWith('/api/quizzes/quiz-1/unlock', { method: 'POST', body: { password: 'nope', class_id: 'class-1' } });
});

it('unlockThenStart: the right password unlocks, then starts', async () => {
  const order: string[] = [];
  vi.mocked(api).mockImplementationOnce(async () => { order.push('unlock'); return { ok: true }; });
  await unlockThenStart({ quiz: { id: 'quiz-1', password_required: true }, classId: 'class-1', password: 'x', start: async () => { order.push('start'); } });
  expect(order).toEqual(['unlock', 'start']);
});

it('unlockThenStart: a quiz without a password never calls the server', async () => {
  vi.mocked(api).mockClear();
  const start = vi.fn(async () => 'att');
  await unlockThenStart({ quiz: { id: 'quiz-1' }, classId: 'class-1', password: '', start });
  expect(api).not.toHaveBeenCalled();
  expect(start).toHaveBeenCalled();
});

it('unlockThenStart: every attempt -- the attempt id the server names is the one started', async () => {
  vi.mocked(api).mockResolvedValueOnce({ ok: true, required: true, attempt_id: 'quiz-1_student_ab12' });
  const start = vi.fn(async () => 'att');
  await unlockThenStart({ quiz: { id: 'quiz-1', password_required: true }, classId: 'class-1', password: 'x', start });
  expect(start).toHaveBeenCalledWith({ attemptId: 'quiz-1_student_ab12' });
});

it('unlockThenStart: a pass that still counts skips the unlock', async () => {
  vi.mocked(api).mockClear();
  const start = vi.fn(async () => 'att');
  await unlockThenStart({ quiz: { id: 'quiz-1', password_required: true }, classId: 'class-1', password: '', start, needsPassword: false });
  expect(api).not.toHaveBeenCalled();
  expect(start).toHaveBeenCalledWith({ attemptId: null });
});

it('startAttempt: an attempt id from the unlock is written at that id, the only one the pass opens', async () => {
  const attempt = await startAttempt({ ...input, attemptId: 'quiz_student_ab12' });
  expect(addDoc).not.toHaveBeenCalled();
  expect(setDoc).toHaveBeenCalledWith(
    { collection: 'quiz_attempts', id: 'quiz_student_ab12' },
    expect.objectContaining({ quiz_id: 'quiz', class_id: 'class-selected', status: 'in_progress' }),
  );
  expect(attempt.id).toBe('quiz_student_ab12');
});

it('review of #31: a refused Start on a password quiz asks for the password again', () => {
  const refused = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
  expect(startNeedsPasswordAgain({ password_required: true }, refused, { needs_password: true })).toBe(true);
  expect(PASSWORD_AGAIN_MESSAGE).toBe('The quiz could not start. Enter the password again.');
  // Refused for another reason (dropped from the class): the pass check no
  // longer asks, or refuses the student outright -- no password loop.
  expect(startNeedsPasswordAgain({ password_required: true }, refused, { needs_password: false })).toBe(false);
  expect(startNeedsPasswordAgain({ password_required: true }, refused, null)).toBe(false);
  // Not on a quiz without a password, and not for the unlock's own refusals.
  expect(startNeedsPasswordAgain({}, refused)).toBe(false);
  expect(startNeedsPasswordAgain({ password_required: true }, Object.assign(new Error('x'), { code: 'wrong_password' }))).toBe(false);
});
