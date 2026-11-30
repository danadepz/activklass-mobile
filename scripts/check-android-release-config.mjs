import { missingReleaseEnv, resolveProductionReleaseEnv } from './releaseConfig.mjs';

let resolved;
try {
  resolved = resolveProductionReleaseEnv(process.cwd());
} catch {
  console.error(
    'Android release stopped: Expo production environment resolution failed; no APK was built. ' +
      'Check the production .env files and shell configuration. No values were printed.'
  );
  process.exit(1);
}

const missing = missingReleaseEnv(resolved.values);
if (missing.length) {
  console.error(
    `Android release stopped: missing required configuration variables (${missing.join(', ')}); ` +
      'no APK was built.'
  );
  process.exit(1);
}

const sources = process.env.EXPO_NO_DOTENV
  ? 'dotenv disabled'
  : resolved.files.length
    ? resolved.files.join(', ')
    : 'no dotenv files found';
console.log(`Android release configuration check passed (mode=production; dotenv files: ${sources}).`);
