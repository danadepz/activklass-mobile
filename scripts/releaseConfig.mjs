import path from 'node:path';
import { parseProjectEnv } from '@expo/env';

export const REQUIRED_RELEASE_ENV = [
  'EXPO_PUBLIC_API_URL',
  'EXPO_PUBLIC_FIREBASE_API_KEY',
  'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN',
  'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
  'EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET',
  'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
  'EXPO_PUBLIC_FIREBASE_APP_ID',
];

export function resolveProductionReleaseEnv(projectRoot) {
  const mode = process.env.NODE_ENV || 'production';
  if (mode !== 'production') {
    throw new Error('Android release configuration requires production NODE_ENV.');
  }

  const parsed = parseProjectEnv(projectRoot, {
    mode,
    silent: true,
    systemEnv: process.env,
  });

  return {
    // Expo loads dotenv values only when a process variable is undefined.
    values: { ...parsed.env, ...process.env },
    // Retain file names for build evidence; never expose their contents.
    files: parsed.files.map((file) => path.basename(file)),
  };
}

export function missingReleaseEnv(values) {
  return REQUIRED_RELEASE_ENV.filter(
    (name) => typeof values[name] !== 'string' || !values[name].trim()
  );
}
