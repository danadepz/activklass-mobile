/**
 * A student's hand-in for a class task -- the submission bin, mobile side.
 *
 * Port of activklass-web/src/lib/taskSubmissions.js, plus the upload step the
 * web does in components/AttachmentField.jsx + lib/attachments.js. The rule
 * is `task_submissions` in ../activklass-backend/firestore.rules: a student
 * may create or replace only their own row, only on a published task that
 * accepts submissions, only in a class whose roster lists them. The file goes
 * to task_files/{classId}/{taskId}/submissions/{uid}/ (storage.rules: own uid,
 * enrolled, under 25 MB).
 *
 * Same document id, same fields, same wording as the web, so the teacher's
 * submissions view cannot tell which app a hand-in came from.
 */
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { db, storage } from '../config/firebase';
import { formatDay, formatTime, parseWindowDate } from './deliverables';
import { submissionNoteError } from './validation';

/** storage.rules refuses anything at or over this. */
export const SUBMISSION_MAX_BYTES = 25 * 1024 * 1024;

/** Hosts a Firebase Storage download URL is served from (web lib/validation.js). */
const STORAGE_HOST_RE =
  /^([a-z0-9-]+\.)*(firebasestorage\.googleapis\.com|firebasestorage\.app|storage\.googleapis\.com)$/i;

export interface SubmissionAttachment {
  title: string;
  resource_type: 'file' | 'link';
  url: string;
}

export interface Submission {
  task_id?: string;
  class_id?: string;
  student_id?: string;
  attachment?: Partial<SubmissionAttachment> | null;
  note?: string;
  submitted_at?: any;
  resubmitted_count?: number;
}

/** The document id: `{taskId}_{studentId}`. The only place it is built. */
export function submissionId(taskId: string, studentId: string): string {
  return `${taskId}_${studentId}`;
}

/** When a submission landed, from a Firestore Timestamp, Date, number or ISO string. */
export function submittedAt(submission: Submission | null | undefined): Date | null {
  const v = submission?.submitted_at;
  if (v == null) return null;
  const d = typeof v?.toDate === 'function' ? v.toDate() : v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Handed in after the deadline; false when either side has no time. */
export function isLate(submission: Submission | null | undefined, task: { due_at?: unknown } | null | undefined): boolean {
  const at = submittedAt(submission);
  const due = parseWindowDate(task?.due_at);
  if (!at || !due) return false;
  return at.getTime() > due.getTime();
}

/** "Submitted · 09-19-26, 3:12 PM", with " · late" when it was. */
export function describeSubmission(submission: Submission | null | undefined, task: { due_at?: unknown } | null | undefined): string {
  const at = submittedAt(submission);
  if (!at) return 'Submitted';
  return `Submitted · ${formatDay(at)}, ${formatTime(at)}${isLate(submission, task) ? ' · late' : ''}`;
}

function isHttpUrl(text: string): boolean {
  try {
    const u = new URL(text);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** web lib/validation.js taskAttachmentError -- same sentences. */
export function taskAttachmentError(attachment: Partial<SubmissionAttachment> | null | undefined): string {
  const type = attachment?.resource_type;
  const url = String(attachment?.url ?? '').trim();
  if (type !== 'file' && type !== 'link') return 'An attachment is either an uploaded file or a link.';
  if (!url) return type === 'file' ? 'The file did not finish uploading. Try again.' : 'Paste the link.';
  if (!isHttpUrl(url)) return 'A link must be a full web address starting with https://.';
  if (type === 'file') {
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      /* refused below */
    }
    if (!STORAGE_HOST_RE.test(host)) return 'A file attachment must come from an upload. To use a link, add it as a link instead.';
  }
  return '';
}

/**
 * Create or replace the student's submission for a task. One setDoc at the
 * derived id, so a re-submit replaces the row rather than adding a second.
 * Throws a sentence a student can read before any write when the attachment
 * or the note is not acceptable.
 */
export async function submitWork({
  taskId,
  classId,
  studentId,
  attachment,
  note = '',
  existing = null,
}: {
  taskId: string;
  classId: string;
  studentId: string;
  attachment: SubmissionAttachment;
  note?: string;
  existing?: Submission | null;
}): Promise<void> {
  const problem = taskAttachmentError(attachment) || submissionNoteError(note);
  if (problem) throw new Error(problem);
  await setDoc(doc(db, 'task_submissions', submissionId(taskId, studentId)), {
    task_id: taskId,
    class_id: classId,
    student_id: studentId,
    attachment: {
      title: String(attachment.title ?? '').trim() || attachment.url,
      resource_type: attachment.resource_type,
      url: String(attachment.url).trim(),
    },
    note: String(note ?? '').trim(),
    submitted_at: serverTimestamp(),
    resubmitted_count: existing ? (Number(existing.resubmitted_count) || 0) + 1 : 0,
  });
}

/** The Storage folder a student's file for a task goes under (storage.rules). */
export function submissionFilePath(classId: string, taskId: string, studentId: string, fileName: string): string {
  return `task_files/${classId}/${taskId}/submissions/${studentId}/${fileName}`;
}

/** web lib/attachments.js composeDownloadName: a safe name the browser saves it as. */
export function composeDownloadName(originalName: string | null | undefined): string {
  const name = (originalName ?? '').trim();
  const dot = name.lastIndexOf('.');
  const hasExt = dot > 0 && dot < name.length - 1;
  const base = hasExt ? name.slice(0, dot) : name;
  const ext = hasExt ? name.slice(dot).toLowerCase() : '';
  const slug = base.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${slug || 'file'}${ext}`;
}

/** Why a picked file cannot be handed in, or '' when it can. */
export function pickedFileError(file: { size?: number | null } | null | undefined): string {
  if (file?.size != null && file.size >= SUBMISSION_MAX_BYTES) {
    return 'That file is too large. Files must be under 25 MB — try a smaller file or submit a link instead.';
  }
  return '';
}

/**
 * Upload a file picked on the device and return its download URL.
 * The name is prefixed with the time, as the web does, so two files with the
 * same name never overwrite each other.
 */
export async function uploadSubmissionFile({
  classId,
  taskId,
  studentId,
  file,
}: {
  classId: string;
  taskId: string;
  studentId: string;
  file: { uri: string; name: string; mimeType?: string | null; size?: number | null };
}): Promise<string> {
  const tooBig = pickedFileError(file);
  if (tooBig) throw new Error(tooBig);
  const fileRef = storageRef(
    storage,
    submissionFilePath(classId, taskId, studentId, `${Date.now()}-${composeDownloadName(file.name)}`),
  );
  try {
    const blob = await (await fetch(file.uri)).blob();
    await uploadBytes(fileRef, blob, {
      contentType: file.mimeType || undefined,
      contentDisposition: `inline; filename="${composeDownloadName(file.name)}"`,
    });
    return await getDownloadURL(fileRef);
  } catch (err: any) {
    console.error('[taskSubmissions] upload failed:', err);
    if (err?.code === 'storage/unauthorized') {
      throw new Error('You cannot upload to this task. Submissions may be closed, or you are no longer in this class.');
    }
    throw new Error('Your file could not be uploaded. Check your connection and try again.');
  }
}
