/**
 * TypeScript port of activklass-web src/lib/deliverables.js: the one shape a
 * quiz and a class task share once a screen has to say "open", "due today",
 * "closed on Friday" -- and the dashboard's "Up next" sections built on it.
 *
 * The web student's Quizzes tab, Modules tab and dashboard derive each item's
 * state and its chip sentence there; this is the same derivation for the
 * mobile Quizzes tab (T-252) and the mobile dashboard's Up Next, so one quiz
 * or task reads "Closed" or "Due today" on both clients.
 * activklass-web src/lib/portParity.test.js and deliverablesParity.test.js
 * import this file and hold it equal to the original -- edit both, or they fail.
 *
 * Dates are the zone-less 'YYYY-MM-DDTHH:mm' strings a quiz or task stores,
 * read as local time exactly like canStart() in quizAttempts.ts.
 */
import { classDeadline, finishedAttempts, type Attempt, type AttemptQuiz } from './quizAttempts';

export type DeliverableState = 'scheduled' | 'open' | 'due_today' | 'overdue' | 'closed' | 'done';

/** The label a chip shows for each kind. 'other' reads as a plain task. */
export const KIND_LABEL: Record<string, string> = {
  quiz: 'Quiz',
  activity: 'Activity',
  assignment: 'Assignment',
  exam: 'Exam',
  other: 'Task',
};

/** The kinds a class task may carry. */
export const TASK_KINDS = ['activity', 'assignment', 'exam', 'other'];

export interface Deliverable {
  id: string;
  source: 'quiz' | 'task';
  kind: string;
  title: string;
  classId: string;
  className: string;
  topicId: string | null;
  opensAt: Date | null;
  dueAt: Date | null;
  closedByTeacher: boolean;
  done: boolean;
  state: DeliverableState;
  /** Task only: the student's own hand-in, when there is one. */
  submission?: any | null;
  points?: number | null;
  /** Mobile only: the attempt a finished quiz's result opens (not in the web shape). */
  latestAttemptId?: string | null;
}

/** Kept for the class screen, which only ever builds quizzes. */
export type QuizDeliverable = Deliverable;

/** The word the web class page's card badge uses per state (WindowChip.jsx STATE_TONE.badge). */
export const STATE_BADGE: Record<DeliverableState, string | null> = {
  scheduled: 'Not open yet',
  open: null,
  due_today: 'Due today',
  overdue: 'Overdue',
  closed: 'Closed',
  done: 'Done',
};

export function parseWindowDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const d = new Date(value.trim());
  return Number.isNaN(d.getTime()) ? null : d;
}

/** A quiz reaches a student if it is assigned to everyone or names them. */
export function assignedToStudent(quiz: { assigned_to?: unknown } | null | undefined, studentId: string): boolean {
  const a = quiz?.assigned_to;
  return !a || a === 'all' || (Array.isArray(a) && a.includes(studentId));
}

export function fromQuiz(
  quiz: (AttemptQuiz & { id?: string; title?: string; topic_id?: string | null }) | null | undefined,
  {
    classId = '',
    className = '',
    attempts = [],
    now = Date.now(),
  }: { classId?: string; className?: string; attempts?: Attempt[]; now?: number | Date } = {},
): Deliverable {
  const finished = finishedAttempts(attempts);
  const d: Deliverable = {
    id: quiz?.id ?? '',
    source: 'quiz',
    kind: 'quiz',
    title: quiz?.title ?? 'Quiz',
    classId,
    className,
    topicId: quiz?.topic_id ?? null,
    opensAt: parseWindowDate(quiz?.opens_at),
    // The class's own deadline when the teacher set one (classDeadline).
    dueAt: parseWindowDate(classDeadline(quiz, classId)),
    closedByTeacher: quiz?.status === 'closed',
    done: finished.length > 0,
    state: 'open',
    latestAttemptId: (finished[finished.length - 1]?.id as string | undefined) ?? null,
  };
  d.state = stateOf(d, now);
  return d;
}

function pointsOf(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * A class task (activity, assignment, paper exam). Never closed -- past its
 * deadline it is overdue. Done only when the student handed work in through
 * the app (`submission`), as on the web.
 */
export function fromTask(
  task: any,
  { className = '', now = Date.now(), submission = null }: { className?: string; now?: number | Date; submission?: any | null } = {},
): Deliverable {
  const kind = TASK_KINDS.includes(task?.kind) ? task.kind : 'other';
  const d: Deliverable = {
    id: task?.id ?? '',
    source: 'task',
    kind,
    title: task?.title ?? KIND_LABEL[kind],
    classId: task?.class_id ?? '',
    className,
    topicId: task?.topic_id ?? null,
    opensAt: parseWindowDate(task?.opens_at),
    dueAt: parseWindowDate(task?.due_at),
    closedByTeacher: false,
    done: !!submission,
    state: 'open',
    submission: submission ?? null,
    points: pointsOf(task?.points),
  };
  d.state = stateOf(d, now);
  return d;
}

const toMs = (value: number | Date) => (value instanceof Date ? value.getTime() : Number(value));

const sameLocalDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Same order as the web: done, then closed, then not-yet-open, overdue, due today, open. */
export function stateOf(d: Partial<Deliverable> | null | undefined, now: number | Date = Date.now()): DeliverableState {
  const t = toMs(now);
  const opens = d?.opensAt ? toMs(d.opensAt) : null;
  const due = d?.dueAt ? toMs(d.dueAt) : null;

  if (d?.done) return 'done';
  if (d?.source === 'quiz' && (d.closedByTeacher || (due != null && t > due))) return 'closed';
  if (opens != null && t < opens) return 'scheduled';
  if (due != null && t > due) return 'overdue';
  if (due != null && sameLocalDay(new Date(due), new Date(t))) return 'due_today';
  return 'open';
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(now: number | Date): number {
  const d = new Date(toMs(now));
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Soonest deadline first, then soonest opening, then title; undated last. */
function compareDeliverables(a: Deliverable, b: Deliverable): number {
  const ad = a.dueAt ? toMs(a.dueAt) : Infinity;
  const bd = b.dueAt ? toMs(b.dueAt) : Infinity;
  if (ad !== bd) return ad - bd;
  const ao = a.opensAt ? toMs(a.opensAt) : Infinity;
  const bo = b.opensAt ? toMs(b.opensAt) : Infinity;
  if (ao !== bo) return ao - bo;
  return String(a.title ?? '').localeCompare(String(b.title ?? ''));
}

export function sortDeliverables(list: Deliverable[] | null | undefined): Deliverable[] {
  return [...(list ?? [])].sort(compareDeliverables);
}

export interface Buckets {
  overdue: Deliverable[];
  today: Deliverable[];
  thisWeek: Deliverable[];
  later: Deliverable[];
  notYetOpen: Deliverable[];
  done: Deliverable[];
}

/** The dashboard's "Up next" sections -- the web's bucket(), same rules. */
export function bucket(list: Deliverable[] | null | undefined, now: number | Date = Date.now()): Buckets {
  const out: Buckets = { overdue: [], today: [], thisWeek: [], later: [], notYetOpen: [], done: [] };
  const weekEnd = startOfDay(now) + 7 * DAY_MS;
  for (const d of sortDeliverables(list)) {
    const state = stateOf(d, now);
    if (state === 'done') out.done.push(d);
    else if (state === 'overdue' || state === 'closed') out.overdue.push(d);
    else if (state === 'scheduled') out.notYetOpen.push(d);
    else if (state === 'due_today') out.today.push(d);
    else if (d.dueAt && toMs(d.dueAt) < weekEnd) out.thisWeek.push(d);
    else out.later.push(d);
  }
  return out;
}

/** "09-15-26": numeric mm-dd-yy, as the web chip writes it (T-150). */
export function formatDay(date: number | Date): string {
  const d = new Date(toMs(date));
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${mm}-${dd}-${String(d.getFullYear()).slice(-2)}`;
}

/** "8:00 AM", "11:59 PM", "12:00 AM". */
export function formatTime(date: number | Date): string {
  const d = new Date(toMs(date));
  const h = d.getHours();
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const formatDayTime = (date: number | Date) => `${formatDay(date)}, ${formatTime(date)}`;

/** A task's Submitted line -- late when handed in after the deadline, strict. */
function describeSubmitted(d: Deliverable): string {
  const v = d.submission?.submitted_at;
  const at: Date | null =
    v == null ? null : typeof v?.toDate === 'function' ? v.toDate() : v instanceof Date ? v : new Date(v);
  if (!at || Number.isNaN(at.getTime())) return 'Submitted';
  const late = d.dueAt ? at.getTime() > toMs(d.dueAt) : false;
  return `Submitted · ${formatDayTime(at)}${late ? ' · late' : ''}`;
}

/** The chip sentence for a deliverable's window -- the web's describeWindow(). */
export function describeWindow(d: Deliverable, now: number | Date = Date.now()): string {
  switch (stateOf(d, now)) {
    case 'done':
      return d.source === 'task' && d.submission ? describeSubmitted(d) : 'Done';
    case 'scheduled':
      return `Opens ${formatDayTime(d.opensAt!)}`;
    case 'due_today':
      return `Due today, ${formatTime(d.dueAt!)}`;
    case 'overdue':
      return `Overdue since ${formatDay(d.dueAt!)}`;
    case 'closed':
      return d.dueAt && !(d.closedByTeacher && toMs(now) <= toMs(d.dueAt))
        ? `Closed ${formatDay(d.dueAt)}`
        : 'Closed';
    default:
      return d.dueAt ? `Due ${formatDayTime(d.dueAt)}` : 'No deadline';
  }
}
