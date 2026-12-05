/**
 * Evidence a student attaches to a score or attendance contest: an excuse
 * letter, a medical certificate, a photo of an answer sheet.
 *
 * storage.rules (activklass-backend) allows exactly these two folders, each
 * ONE level below the student's uid:
 *
 *   contest_files/{classId}/{studentId}/{fileName}    score contests
 *   excuse_letters/{classId}/{studentId}/{fileName}   attendance contests
 *
 * written only by that student, only into a class they are enrolled in, and
 * only a PDF, a Word file or an image under 10 MB (`isExcuseFile`). The file
 * name carries the time so two uploads never overwrite each other; the
 * contest document stores the download URL in `excuse_url`, which is how the
 * teacher's contest list finds it -- the path itself is never read back.
 */
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { storage } from '../config/firebase';
import { composeDownloadName } from './taskSubmissions';

export type ContestKind = 'grade' | 'attendance';

/** storage.rules isExcuseFile: strictly under 10 MB. */
export const EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;

/** What the picker offers -- the types isExcuseFile accepts. */
export const EVIDENCE_PICKER_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/*',
];

const BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

const ACCEPTED_RE =
  /^(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|image\/.+)$/;

/**
 * The content type to upload with. The rule judges the stored type, so a file
 * the picker could not label is named from its extension rather than sent
 * untyped (which the rule would refuse).
 */
export function evidenceContentType(file: { name?: string | null; mimeType?: string | null }): string | null {
  const given = (file.mimeType ?? '').trim().toLowerCase();
  if (ACCEPTED_RE.test(given)) return given;
  const ext = (file.name ?? '').split('.').pop()?.toLowerCase() ?? '';
  return BY_EXTENSION[ext] ?? null;
}

/** Why this file cannot be attached, or '' when it can. */
export function evidenceFileError(file: { name?: string | null; mimeType?: string | null; size?: number | null }): string {
  if (!evidenceContentType(file)) return 'Attach a PDF, a Word document or a photo.';
  if (file.size != null && file.size >= EVIDENCE_MAX_BYTES) {
    return 'That file is too large. Evidence must be under 10 MB — try a smaller file or a photo.';
  }
  return '';
}

export function evidencePath(kind: ContestKind, classId: string, studentId: string, fileName: string): string {
  const folder = kind === 'grade' ? 'contest_files' : 'excuse_letters';
  return `${folder}/${classId}/${studentId}/${Date.now()}-${composeDownloadName(fileName)}`;
}

/** Upload a picked file and return its download URL. Throws a sentence a student can read. */
export async function uploadContestEvidence({
  kind,
  classId,
  studentId,
  file,
}: {
  kind: ContestKind;
  classId: string;
  studentId: string;
  file: { uri: string; name: string; mimeType?: string | null; size?: number | null };
}): Promise<string> {
  const problem = evidenceFileError(file);
  if (problem) throw new Error(problem);
  const contentType = evidenceContentType(file) as string;
  const fileRef = storageRef(storage, evidencePath(kind, classId, studentId, file.name));
  try {
    const blob = await (await fetch(file.uri)).blob();
    await uploadBytes(fileRef, blob, {
      contentType,
      contentDisposition: `inline; filename="${composeDownloadName(file.name)}"`,
    });
    return await getDownloadURL(fileRef);
  } catch (err: any) {
    console.error('[contestEvidence] upload failed:', err);
    if (err?.code === 'storage/unauthorized') {
      throw new Error('This file could not be attached. Check that it is a PDF, Word document or photo under 10 MB.');
    }
    throw new Error('Your file could not be uploaded. Check your connection and try again.');
  }
}
