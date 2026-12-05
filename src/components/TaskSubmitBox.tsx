import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, Linking } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useThemeColors } from '../theme';
import {
  Submission,
  SubmissionAttachment,
  describeSubmission,
  isLate,
  pickedFileError,
  submitWork,
  uploadSubmissionFile,
} from '../lib/taskSubmissions';
import { SUBMISSION_NOTE_MAX } from '../lib/validation';

interface Props {
  task: any;
  classId: string;
  studentId: string;
  /** This student's current submission for the task, if any. */
  submission: Submission | null;
  /** Dropped from the class: an existing hand-in still shows, nothing new goes in. */
  dropped?: boolean;
}

/**
 * The submission bin, student side -- the web SubmitBox
 * (routes/student/classes/$classId/index.jsx). One file or one link, an
 * optional note, Submit. Once in, it reads "Submitted · when" (late if it
 * was) with Replace while the teacher still accepts submissions; after they
 * close it, the hand-in shows read-only. Nothing is graded here.
 */
export default function TaskSubmitBox({ task, classId, studentId, submission, dropped = false }: Props) {
  const c = useThemeColors();
  /* What was just submitted, held until the listener brings the real row,
     so the empty form does not flash back for the second in between. */
  const [justSubmitted, setJustSubmitted] = useState<Submission | null>(null);
  useEffect(() => {
    if (submission) setJustSubmitted(null);
  }, [submission]);
  const existing = submission ?? justSubmitted;
  const open = task.accepts_submissions === true && !dropped;

  const [editing, setEditing] = useState(!existing);
  const [attachment, setAttachment] = useState<SubmissionAttachment | null>(null);
  const [link, setLink] = useState('');
  const [linkMode, setLinkMode] = useState(false);
  const [note, setNote] = useState(existing?.note ?? '');
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pickFile = async () => {
    setError('');
    let result: DocumentPicker.DocumentPickerResult;
    try {
      result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
    } catch (e) {
      console.error('[TaskSubmitBox] picker:', e);
      setError('The file picker could not open. Try again.');
      return;
    }
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    const tooBig = pickedFileError(asset);
    if (tooBig) {
      setError(tooBig);
      return;
    }
    setUploading(true);
    try {
      const url = await uploadSubmissionFile({
        classId,
        taskId: task.id,
        studentId,
        file: { uri: asset.uri, name: asset.name, mimeType: asset.mimeType, size: asset.size },
      });
      setAttachment({ title: asset.name, resource_type: 'file', url });
      setLinkMode(false);
      setLink('');
    } catch (e: any) {
      setError(e?.message || 'Your file could not be uploaded. Try again.');
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    setError('');
    const work: SubmissionAttachment | null =
      attachment ?? (linkMode && link.trim() ? { title: link.trim(), resource_type: 'link', url: link.trim() } : null);
    if (!work) {
      setError('Attach your work first — upload a file or paste a link.');
      return;
    }
    setBusy(true);
    try {
      await submitWork({ taskId: task.id, classId, studentId, attachment: work, note, existing });
      setJustSubmitted({
        attachment: work,
        note: note.trim(),
        submitted_at: new Date(),
        resubmitted_count: existing ? (Number(existing.resubmitted_count) || 0) + 1 : 0,
      });
      setEditing(false);
      setAttachment(null);
      setLink('');
      setLinkMode(false);
    } catch (e: any) {
      // A rule refusal and a dropped connection read the same to the student.
      console.error('[TaskSubmitBox] submit:', e);
      setError(
        /too long|web address|Attach|Paste|uploading|either an uploaded/.test(e?.message ?? '')
          ? e.message
          : 'Your work could not be submitted. Check your connection and try again, or paste a link instead.',
      );
    } finally {
      setBusy(false);
    }
  };

  const late = existing ? isLate(existing, task) : false;
  const submittedUrl = existing?.attachment?.url;

  return (
    <View className="mt-2.5 p-3 rounded-xl border border-hairline bg-surface">
      {existing && (
        <View>
          <Text className={`text-xs font-bold ${late ? 'text-danger' : 'text-success'}`}>
            {describeSubmission(existing, task)}
          </Text>
          {submittedUrl ? (
            <TouchableOpacity
              onPress={() => Linking.openURL(submittedUrl).catch(() => {})}
              accessibilityRole="link"
              className="py-1"
            >
              <Text className="text-accent-text text-xs font-semibold" numberOfLines={1}>
                {existing.attachment?.resource_type === 'link' ? '🔗' : '📄'} {existing.attachment?.title || 'Your work'}
              </Text>
            </TouchableOpacity>
          ) : null}
          {existing.note ? (
            <Text className="text-ink-muted text-xs italic">“{existing.note}”</Text>
          ) : null}
          {open && !editing && (
            <TouchableOpacity
              onPress={() => setEditing(true)}
              accessibilityRole="button"
              className="self-start mt-2 px-3 py-2 rounded-lg border border-hairline"
            >
              <Text className="text-ink text-xs font-bold">Replace</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {!open && (
        <Text className="text-ink-faint text-xs mt-1">
          {existing ? 'Submissions are closed. Your work above is what the teacher has.' : 'Submissions are closed.'}
        </Text>
      )}

      {open && editing && (
        <View className={existing ? 'mt-3 pt-3 border-t border-hairline' : ''}>
          {!existing && <Text className="text-ink text-xs font-bold mb-2">Hand in your work</Text>}

          {attachment ? (
            <View className="flex-row items-center justify-between p-2.5 rounded-lg bg-sunken border border-hairline">
              <Text className="text-ink text-xs font-semibold flex-1 pr-2" numberOfLines={1}>
                📄 {attachment.title}
              </Text>
              <TouchableOpacity onPress={() => setAttachment(null)} accessibilityRole="button" className="px-2 py-1">
                <Text className="text-ink-muted text-xs font-semibold">Remove</Text>
              </TouchableOpacity>
            </View>
          ) : linkMode ? (
            <View>
              <TextInput
                value={link}
                onChangeText={setLink}
                placeholder="https://…"
                placeholderTextColor={c.inkFaint}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                className="border border-hairline rounded-lg px-3 py-2.5 text-ink text-sm bg-sunken"
              />
              <TouchableOpacity onPress={() => { setLinkMode(false); setLink(''); }} className="self-start py-1.5">
                <Text className="text-ink-muted text-xs font-semibold">Upload a file instead</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View className="flex-row gap-2">
              <TouchableOpacity
                onPress={pickFile}
                disabled={uploading || busy}
                accessibilityRole="button"
                className="flex-1 flex-row items-center justify-center py-2.5 rounded-lg border border-accent/40 bg-accent/10 min-h-[44px]"
              >
                {uploading ? (
                  <>
                    <ActivityIndicator size="small" color={c.accentText} />
                    <Text className="text-accent-text text-xs font-bold ml-2">Uploading…</Text>
                  </>
                ) : (
                  <Text className="text-accent-text text-xs font-bold">Choose file</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setLinkMode(true)}
                disabled={uploading || busy}
                accessibilityRole="button"
                className="flex-1 items-center justify-center py-2.5 rounded-lg border border-hairline min-h-[44px]"
              >
                <Text className="text-ink text-xs font-bold">Paste a link</Text>
              </TouchableOpacity>
            </View>
          )}

          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={SUBMISSION_NOTE_MAX}
            multiline
            placeholder="A note for your teacher (optional)"
            placeholderTextColor={c.inkFaint}
            className="border border-hairline rounded-lg px-3 py-2.5 mt-2 text-ink text-sm bg-sunken min-h-[56px]"
            style={{ textAlignVertical: 'top' }}
          />

          {error ? (
            <Text accessibilityRole="alert" className="text-danger text-xs mt-2">{error}</Text>
          ) : null}

          <View className="flex-row items-center mt-2.5">
            <TouchableOpacity
              onPress={submit}
              disabled={busy || uploading}
              accessibilityRole="button"
              className={`px-4 py-2.5 rounded-lg bg-accent min-h-[44px] justify-center ${busy || uploading ? 'opacity-50' : ''}`}
            >
              <Text className="text-on-accent text-xs font-bold">
                {busy ? 'Submitting…' : existing ? 'Submit replacement' : 'Submit'}
              </Text>
            </TouchableOpacity>
            {existing && (
              <TouchableOpacity
                onPress={() => { setEditing(false); setError(''); setAttachment(null); setLink(''); setLinkMode(false); }}
                disabled={busy}
                className="px-3 py-2.5"
              >
                <Text className="text-ink-muted text-xs font-semibold">Keep what I submitted</Text>
              </TouchableOpacity>
            )}
          </View>
          <Text className="text-ink-faint text-[11px] mt-1.5">
            {existing ? 'Replacing overwrites your earlier submission.' : 'You can replace it until the teacher closes submissions.'}
          </Text>
        </View>
      )}
    </View>
  );
}
