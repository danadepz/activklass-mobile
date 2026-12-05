import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useThemeColors } from '../theme';
import { ContestKind, EVIDENCE_PICKER_TYPES, evidenceFileError, uploadContestEvidence } from '../lib/contestEvidence';

interface Props {
  kind: ContestKind;
  classId: string;
  studentId: string;
  label: string;
  /** The uploaded file's URL, or null when nothing is attached. */
  onChange: (url: string | null) => void;
  /** True while a file is uploading, so the form can hold its submit. */
  onBusyChange?: (busy: boolean) => void;
}

/**
 * "Attach evidence (optional)" for the two contest forms -- the web's
 * AttachmentField on those forms. The file uploads the moment it is picked;
 * the form submits only the URL.
 */
export default function EvidencePicker({ kind, classId, studentId, label, onChange, onBusyChange }: Props) {
  const c = useThemeColors();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setUploading = (v: boolean) => {
    setBusy(v);
    onBusyChange?.(v);
  };

  const pick = async () => {
    setError('');
    let result: DocumentPicker.DocumentPickerResult;
    try {
      result = await DocumentPicker.getDocumentAsync({
        type: EVIDENCE_PICKER_TYPES,
        copyToCacheDirectory: true,
        multiple: false,
      });
    } catch (e) {
      console.error('[EvidencePicker] picker:', e);
      setError('The file picker could not open. Try again.');
      return;
    }
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    const problem = evidenceFileError(asset);
    if (problem) {
      setError(problem);
      return;
    }
    setUploading(true);
    try {
      const url = await uploadContestEvidence({
        kind,
        classId,
        studentId,
        file: { uri: asset.uri, name: asset.name, mimeType: asset.mimeType, size: asset.size },
      });
      setName(asset.name);
      onChange(url);
    } catch (e: any) {
      setError(e?.message || 'Your file could not be uploaded. Try again.');
    } finally {
      setUploading(false);
    }
  };

  const remove = () => {
    setName(null);
    setError('');
    onChange(null);
  };

  return (
    <View className="mb-4">
      {name ? (
        <View className="flex-row items-center justify-between p-3 rounded-xl bg-sunken border border-hairline">
          <Text className="text-ink text-xs font-semibold flex-1 pr-2" numberOfLines={1}>📄 {name}</Text>
          <TouchableOpacity onPress={remove} accessibilityRole="button" className="px-2 py-1">
            <Text className="text-ink-muted text-xs font-semibold">Remove</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity
          onPress={pick}
          disabled={busy}
          accessibilityRole="button"
          className="flex-row items-center justify-center p-3 rounded-xl border border-dashed border-accent/40 min-h-[44px]"
        >
          {busy ? (
            <>
              <ActivityIndicator size="small" color={c.accentText} />
              <Text className="text-accent-text text-xs font-bold ml-2">Uploading…</Text>
            </>
          ) : (
            <Text className="text-accent-text text-xs font-bold">{label}</Text>
          )}
        </TouchableOpacity>
      )}
      {!name && !busy ? (
        <Text className="text-ink-faint text-[10px] mt-1">PDF, Word or photo, under 10 MB.</Text>
      ) : null}
      {error ? <Text accessibilityRole="alert" className="text-danger text-xs mt-1.5">{error}</Text> : null}
    </View>
  );
}
