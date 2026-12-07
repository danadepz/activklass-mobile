/**
 * This phone's id, for "one device per quiz sitting" (lib/quizAttempts.ts
 * attemptOnOtherDevice). Random, kept in AsyncStorage, written only onto the
 * student's own attempt document. Reinstalling the app makes it "another
 * device", which is the point: an attempt open somewhere else stays there.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'activklass.device_id';
let memo: string | null = null;

function fresh(): string {
  let hex = '';
  for (let i = 0; i < 24; i++) hex += Math.floor(Math.random() * 16).toString(16);
  return `m-${Date.now().toString(36)}-${hex}`;
}

export const DEVICE_KIND = 'mobile';

export async function getDeviceId(): Promise<string> {
  if (memo) return memo;
  try {
    const stored = await AsyncStorage.getItem(KEY);
    if (stored) return (memo = stored);
  } catch {
    /* storage unreadable: a fresh id still binds this session */
  }
  memo = fresh();
  try {
    await AsyncStorage.setItem(KEY, memo);
  } catch {
    /* kept in memory for this run */
  }
  return memo;
}
