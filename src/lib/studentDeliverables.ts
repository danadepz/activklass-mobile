/**
 * Everything the signed-in student has to finish, across every class: quizzes
 * with a window and published class tasks, one list, deadline first -- the
 * mobile dashboard's "Up Next". Port of activklass-web
 * src/hooks/useStudentDeliverables.js; the reads are the same shapes, each
 * one the shape its rule can prove:
 *
 *   classes          where('student_ids', 'array-contains', uid)
 *   quizzes          where('class_ids', 'array-contains', classId), per class
 *   class_tasks      where('class_id', 'in', chunk) + where('status', '==', 'published'),
 *                    chunked at 10 (the web's IN_CHUNK: the rules engine refuses
 *                    larger `in` reads it has to judge per document)
 *   quiz_attempts    where('student_id', '==', uid), once
 *   task_submissions where('student_id', '==', uid), once
 *
 * Every per-class and per-chunk read is settled on its own, so one class that
 * fails costs that class's items and nothing else; those classes are returned
 * so the panel can say so.
 */
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../config/firebase';
import { Deliverable, assignedToStudent, fromQuiz, fromTask, sortDeliverables } from './deliverables';

export const IN_CHUNK = 10;

/** What the student's screens call a class: "SCI9 · Science 9". */
export function studentClassName(c: any): string {
  const subject = c?.subject || c?.section || c?.name || '';
  return c?.subject_code ? `${c.subject_code} · ${subject}`.replace(/ · $/, '') : subject || 'Class';
}

const docs = (snap: any) => snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));

type Settled<T> = { status: 'fulfilled'; value: T } | { status: 'rejected'; reason: unknown };

export interface DeliverablesResult {
  items: Deliverable[];
  failed: { classId: string; label: string }[];
}

/** Fold the settled reads into one list. Pure -- the web's assembleDeliverables. */
export function assembleDeliverables({
  classes,
  quizResults,
  taskChunks,
  taskResults,
  attempts,
  submissions = [],
  studentId,
  now = Date.now(),
}: {
  classes: any[];
  quizResults: Settled<any[]>[];
  taskChunks: string[][];
  taskResults: Settled<any[]>[];
  attempts: any[];
  submissions?: any[];
  studentId: string;
  now?: number | Date;
}): DeliverablesResult {
  const byId = new Map(classes.map((c) => [c.id, c]));
  const failedIds = new Set<string>();
  const items: Deliverable[] = [];
  // A class the student was dropped from contributes nothing, and is not a failure.
  const droppedIds = new Set(
    classes.filter((c) => (c?.dropped_student_ids ?? []).includes(studentId)).map((c) => c.id),
  );

  quizResults.forEach((r, i) => {
    const c = classes[i];
    if (droppedIds.has(c.id)) return;
    if (r.status !== 'fulfilled') {
      failedIds.add(c.id);
      return;
    }
    for (const q of r.value) {
      if (q.status !== 'published' && q.status !== 'closed') continue;
      if (!assignedToStudent(q, studentId)) continue;
      const own = (attempts ?? []).filter((a) => a.quiz_id === q.id && a.class_id === c.id);
      items.push(fromQuiz(q, { classId: c.id, className: studentClassName(c), attempts: own, now }));
    }
  });

  const submissionByTask = new Map((submissions ?? []).map((sub) => [sub.task_id, sub]));
  taskResults.forEach((r, i) => {
    if (r.status !== 'fulfilled') {
      taskChunks[i].forEach((id) => {
        if (!droppedIds.has(id)) failedIds.add(id);
      });
      return;
    }
    for (const t of r.value) {
      if (droppedIds.has(t.class_id)) continue;
      items.push(
        fromTask(t, {
          className: studentClassName(byId.get(t.class_id)),
          now,
          submission: submissionByTask.get(t.id) ?? null,
        }),
      );
    }
  });

  const failed = classes
    .filter((c) => failedIds.has(c.id))
    .map((c) => ({ classId: c.id, label: studentClassName(c) }));
  return { items: sortDeliverables(items), failed };
}

const settle = <T,>(p: Promise<T>): Promise<Settled<T>> =>
  p.then(
    (value) => ({ status: 'fulfilled' as const, value }),
    (reason) => ({ status: 'rejected' as const, reason }),
  );

export async function loadStudentDeliverables(studentId: string): Promise<DeliverablesResult> {
  const classes = docs(
    await getDocs(query(collection(db, 'classes'), where('student_ids', 'array-contains', studentId))),
  );
  const classIds: string[] = classes.map((c: any) => c.id);
  const taskChunks: string[][] = [];
  for (let i = 0; i < classIds.length; i += IN_CHUNK) taskChunks.push(classIds.slice(i, i + IN_CHUNK));

  const [quizResults, taskResults, attempts, submissions] = await Promise.all([
    Promise.all(
      classes.map((c: any) =>
        settle(getDocs(query(collection(db, 'quizzes'), where('class_ids', 'array-contains', c.id))).then(docs)),
      ),
    ),
    Promise.all(
      taskChunks.map((chunk) =>
        settle(
          getDocs(
            query(collection(db, 'class_tasks'), where('class_id', 'in', chunk), where('status', '==', 'published')),
          ).then(docs),
        ),
      ),
    ),
    // Without attempts every quiz reads as not done; the list still shows.
    getDocs(query(collection(db, 'quiz_attempts'), where('student_id', '==', studentId)))
      .then(docs)
      .catch((err) => {
        console.error('Up Next: quiz attempts did not load', err);
        return [];
      }),
    getDocs(query(collection(db, 'task_submissions'), where('student_id', '==', studentId)))
      .then(docs)
      .catch((err) => {
        console.error('Up Next: task submissions did not load', err);
        return [];
      }),
  ]);

  quizResults.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`Up Next: quizzes for class ${classes[i].id} did not load`, r.reason);
  });
  taskResults.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`Up Next: tasks for ${taskChunks[i].join(', ')} did not load`, r.reason);
  });

  return assembleDeliverables({ classes, quizResults, taskChunks, taskResults, attempts, submissions, studentId });
}
