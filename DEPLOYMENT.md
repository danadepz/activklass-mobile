# Deployment

## Reproducible Android build from a clean checkout

This repository uses Expo Continuous Native Generation (CNG): `app.json` and the locked Expo packages define the native project, while `/android` and `/ios` are ignored and are not tracked. Expo Prebuild is the intended way to materialize a native project. The repository has no `eas.json` or checked-in EAS workflow.

On Windows with the Android SDK/Java toolchain installed:

```powershell
npm ci
npx expo prebuild --platform android
npm run build:apk
```

`npx expo prebuild --platform android` generates the ignored `android/` project and Gradle wrapper from the app config. Then `npm run build:apk` runs `scripts/check-android-release-config.mjs` before `android/gradlew.bat assembleRelease`; after a successful build, the existing script copies `app-release.apk` to `ActivKlass.apk` in the repository root and parent directory. Those two copies use `-Force` and can overwrite existing files, so preserve any artifact that must remain before running the command.

The preflight uses Expo SDK 57's `@expo/env` resolver in production mode. It validates that `EXPO_PUBLIC_API_URL` and all six Firebase client configuration variables resolve to non-empty values. It follows Expo's production file order (`.env.production.local`, `.env.local`, `.env.production`, `.env`), with defined process environment variables taking precedence. A release command with inherited `NODE_ENV` set to a value other than `production` stops before Gradle so the check cannot validate a different dotenv mode from the release bundle. `EXPO_NO_DOTENV=1` disables dotenv file loading just as it does for Expo; when set, the required values must be supplied through the process environment. Diagnostics report missing variable names and the names of resolved dotenv files only, or explicitly say when dotenv is disabled or no files were found. They never print configuration values. See [Expo SDK 57 Metro environment settings](https://docs.expo.dev/versions/v57.0.0/config/metro/) and the [Expo environment variables guide](https://docs.expo.dev/guides/environment-variables/).

Use `npm run build:apk` as the supported local release command. Invoking `gradlew assembleRelease` directly from a shell or Android Studio bypasses this Node preflight; such an artifact must not be represented as having passed the safeguard. The existing code 9 APK was produced with a direct Gradle invocation, and no build record establishes that this preflight ran as part of that build. This documentation change does not rebuild or replace it.

Expo's [CNG guide](https://docs.expo.dev/workflow/continuous-native-generation/) describes the generate-then-build flow. `npm run build:apk` alone is not a clean-checkout command because the generated Android project is absent until Prebuild runs.

## Publishing script checkout

The ticket desk publisher at `C:\CAPSTONE\_tools\discord\update.py` hard-codes the mobile repository path `C:\CAPSTONE\activklass-mobile`; it does not use the current worktree. On 2026-11-30 that checkout was on branch `codex/finding12-mobile-tester-1.0.5` at `d812b116bd272da396072add3d226f48466d2abe`, with app version `1.0.5`/code `6`. The Phase 1 worktree is separate, detached at `371481b16b51b8b2f47b74fe30b30c46ad44ba91`, with the local code 9 safeguard changes.

If the desk publisher is run while those checkouts remain divergent, it will run `npm run build:apk` in the hard-coded primary checkout and publish from that checkout, not from this worktree. Its build may therefore use stale source/configuration. This task does not modify the publisher. Before any separately authorized publication, confirm that its configured checkout contains the intended reviewed commit and release configuration.

## Required build evidence

For every future private APK candidate, retain:

1. Source commit and working-tree status for the checkout used to build.
2. The `npm run build:apk` command and output showing the production preflight passed, including selected dotenv **file names only**. Do not claim the safeguard ran if Gradle was invoked directly or the output was not captured.
3. APK path, byte size and SHA-256; package name, version name/code, minimum/target SDK; and `apksigner` verification plus certificate SHA-256.
4. Fresh-install or in-place-upgrade, cold-launch, background/foreground and relevant startup results, with device/emulator identity and any limitations.

Never place `.env` contents or resolved configuration values in build logs, reports, commits or review packages. Expo documents that `EXPO_PUBLIC_*` values are embedded in the client bundle; they must not contain private keys or other secrets.

## Signing and distribution remain unverified

The tracked config does not establish a production signing key, a secure signing-secret delivery process, or an active release workflow. A locally generated Gradle release artifact is not automatically proof of a production-signed APK. Do not create or commit signing credentials as part of this documentation task. Before publishing, the maintainer must confirm the signing approach and approved GitHub Release destination, then verify the artifact signature, install/upgrade behavior, version metadata, release tag, and download URL.

`app.json` also declares iOS support, but that does not establish an iOS build or store release.

## Release checklist after signing is established

1. Confirm owner-approved release branch and commit, package/version, signing config, and release destination.
2. Install the documented Android/Java toolchain and run checks from [TESTING.md](TESTING.md).
3. Build from a clean checkout with the commands above and inspect APK metadata/signature.
4. Install and smoke-test on a supported Android device/emulator using non-production test accounts.
5. Publish the reviewed APK through the approved GitHub Release process; confirm release tag, asset, and download URL before sharing.
6. Record artifact version, source commit, and verification; coordinate backend/API compatibility changes.

Do not deploy, publish, overwrite a release asset, or modify production services as part of documentation work. Never commit signing keys, credentials, `.env`, or user data.
