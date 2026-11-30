import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const required = [
  'EXPO_PUBLIC_API_URL',
  'EXPO_PUBLIC_FIREBASE_API_KEY',
  'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN',
  'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
  'EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET',
  'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
  'EXPO_PUBLIC_FIREBASE_APP_ID',
];
const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const releaseCheck = join(projectRoot, 'scripts/check-android-release-config.mjs');
const tempDirectories: string[] = [];

function makeProject() {
  const directory = mkdtempSync(join(tmpdir(), 'activklass-release-config-'));
  tempDirectories.push(directory);
  return directory;
}

function writeEnv(directory: string, file: string, values: Record<string, string>) {
  const contents = Object.entries(values)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');
  writeFileSync(join(directory, file), `${contents}\n`, 'utf8');
}

function fullConfig(value = 'test-only-value') {
  return Object.fromEntries(required.map((name) => [name, value]));
}

function runPreflight(directory: string, overrides: Record<string, string> = {}) {
  const env = { ...process.env, NODE_ENV: 'production' };
  for (const name of required) delete env[name];
  delete env.EXPO_NO_DOTENV;
  Object.assign(env, overrides);

  return spawnSync(process.execPath, [releaseCheck], {
    cwd: directory,
    env,
    encoding: 'utf8',
  });
}

function expectNoValues(result: ReturnType<typeof runPreflight>) {
  expect(result.stdout + result.stderr).not.toContain('test-only-value');
  expect(result.stdout + result.stderr).not.toContain('shell-only-value');
}

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('Android release configuration preflight', () => {
  it('blocks when all required configuration is missing and names every missing variable', () => {
    const result = runPreflight(makeProject());

    expect(result.status).toBe(1);
    for (const name of required) expect(result.stderr).toContain(name);
    expect(result.stderr).toContain('no APK was built');
    expectNoValues(result);
  });

  it('blocks partial configuration and validates the API URL as well as Firebase', () => {
    const directory = makeProject();
    const partial = { ...fullConfig() };
    delete partial.EXPO_PUBLIC_API_URL;
    writeEnv(directory, '.env', partial);

    const result = runPreflight(directory);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('EXPO_PUBLIC_API_URL');
    expect(result.stderr).not.toContain('EXPO_PUBLIC_FIREBASE_PROJECT_ID');
    expectNoValues(result);
  });

  it('blocks an empty Firebase value in otherwise complete configuration', () => {
    const directory = makeProject();
    const partial = { ...fullConfig() };
    delete partial.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET;
    writeEnv(directory, '.env', partial);

    const result = runPreflight(directory, {
      EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: '   ',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET');
    expectNoValues(result);
  });

  it('uses production file order and blocks an empty higher-priority override', () => {
    const directory = makeProject();
    writeEnv(directory, '.env', fullConfig());
    writeEnv(directory, '.env.production', { EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'production-value' });
    writeEnv(directory, '.env.local', { EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'local-value' });
    writeEnv(directory, '.env.production.local', { EXPO_PUBLIC_FIREBASE_PROJECT_ID: '""' });

    const result = runPreflight(directory);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('EXPO_PUBLIC_FIREBASE_PROJECT_ID');
    expectNoValues(result);
  });

  it('accepts configuration supplied only by .env.local instead of false-blocking it', () => {
    const directory = makeProject();
    writeEnv(directory, '.env.local', fullConfig());

    const result = runPreflight(directory);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('.env.local');
    expectNoValues(result);
  });

  it('gives defined shell variables precedence over dotenv files, including empty overrides', () => {
    const directory = makeProject();
    writeEnv(directory, '.env', fullConfig());

    const blocked = runPreflight(directory, { EXPO_PUBLIC_FIREBASE_PROJECT_ID: '' });
    expect(blocked.status).toBe(1);
    expect(blocked.stderr).toContain('EXPO_PUBLIC_FIREBASE_PROJECT_ID');
    expectNoValues(blocked);

    const overridden = runPreflight(directory, { EXPO_PUBLIC_API_URL: 'shell-only-value' });
    expect(overridden.status).toBe(0);
    expect(overridden.stdout).not.toContain('shell-only-value');
  });

  it('honors EXPO_NO_DOTENV and still accepts complete shell configuration', () => {
    const directory = makeProject();
    writeEnv(directory, '.env', fullConfig());

    const disabled = runPreflight(directory, { EXPO_NO_DOTENV: '1' });
    expect(disabled.status).toBe(1);
    for (const name of required) expect(disabled.stderr).toContain(name);
    expectNoValues(disabled);

    const shellConfigured = runPreflight(directory, {
      ...fullConfig('shell-only-value'),
      EXPO_NO_DOTENV: '1',
    });
    expect(shellConfigured.status).toBe(0);
    expect(shellConfigured.stdout).toContain('dotenv disabled');
    expectNoValues(shellConfigured);
  });

  it('rejects an inherited non-production NODE_ENV before release assembly', () => {
    const directory = makeProject();
    writeEnv(directory, '.env.production', fullConfig());

    const result = runPreflight(directory, {
      ...fullConfig(),
      NODE_ENV: 'development',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Expo production environment resolution failed');
    expect(result.stderr).not.toContain('development');
    expectNoValues(result);
  });

  it('reports enabled dotenv with no files distinctly from disabled dotenv', () => {
    const result = runPreflight(makeProject(), fullConfig('shell-only-value'));

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('no dotenv files found');
    expect(result.stdout).not.toContain('dotenv disabled');
    expectNoValues(result);
  });

  it('keeps the preflight wired before Gradle in the documented build command', () => {
    const manifest = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'));
    const command = manifest.scripts['build:apk'];
    const preflightIndex = command.indexOf('node scripts/check-android-release-config.mjs');
    const gradleIndex = command.indexOf('gradlew.bat assembleRelease');

    expect(preflightIndex).toBeGreaterThanOrEqual(0);
    expect(gradleIndex).toBeGreaterThan(preflightIndex);
    expect(command).toMatch(/node scripts\/check-android-release-config\.mjs\s*&&/);
  });
});
