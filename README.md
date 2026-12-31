# LineVault

[![Android APK Build & Release](https://github.com/thilina227/LineVault/actions/workflows/android-apk.yml/badge.svg)](https://github.com/thilina227/LineVault/actions/workflows/android-apk.yml)
[![Latest Release](https://img.shields.io/github/v/release/thilina227/LineVault?label=release)](https://github.com/thilina227/LineVault/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/thilina227/LineVault/total?label=downloads)](https://github.com/thilina227/LineVault/releases)
[![Platform](https://img.shields.io/badge/platform-Android%20%7C%20Web-0F766E?logo=android&logoColor=white)](https://github.com/thilina227/LineVault/releases/latest)
[![Storage](https://img.shields.io/badge/storage-Local--only%20(IndexedDB)-334155)](#features)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)

A mobile-first, 100% local-only call recorder and archive built with React, TypeScript, Vite, Tailwind CSS, IndexedDB, and the Web Audio API. No cloud accounts, no Firebase, and no API keys required. Packaged into an installable Android APK via Capacitor in GitHub Actions.

## Download

- **Latest Release (APK & SHA-256 checksum)**: [Download LineVault Latest Release](https://github.com/thilina227/LineVault/releases/latest)
- **All Releases**: [Browse GitHub Releases](https://github.com/thilina227/LineVault/releases)
- **Latest CI Build Artifacts**: [View Android APK Workflow Runs](https://github.com/thilina227/LineVault/actions/workflows/android-apk.yml)

> Unsigned debug APKs are attached as `LineVault-<version>-debug.apk` until signing secrets are configured; signed releases are published as `LineVault-<version>.apk`.

## Features

- **Dual-channel audio recording** — Captures your microphone on the left channel and shared call/tab audio on the right channel (where supported by the browser/device), with live level meters, pause/resume, and WebM/Opus or MP4/AAC encoding.
- **Audio playback & waveform scrubber** — Interactive dual-track waveform playback with click/drag seek, skip ±10s, playback speed (`0.75x`–`2x`), and mute controls.
- **Tags & notes** — Custom colored tags, auto-saved call notes, and clickable timestamped bookmarks pinned to moments in the recording.
- **Import existing recordings** — Bring in `.mp3`, `.m4a`, `.wav`, `.ogg`, or `.webm` files recorded by a phone dialer to organize, annotate, and manage locally.
- **Auto-record rules** — Configure automatic recording triggers when a call connects (`All calls`, `Unknown callers`, `Incoming`, `Outgoing`, or `Selected contacts`) and test the flow with the built-in call simulator.
- **Retention policy & exceptions** — Flags recordings older than the configured retention period (default **30 days**), with a one-tap **Keep forever** exception to protect important calls indefinitely. Deletions ask for explicit confirmation.
- **Sharing & export** — Share audio files directly via the native Android share sheet (**WhatsApp**, **Google Drive** app, Telegram, Email), send notes to WhatsApp, or download recordings locally.
- **100% on-device storage** — Recordings, audio blobs, tags, and settings stay privately on your device in IndexedDB. Light and dark modes are supported.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS 4, Lucide Icons
- **Storage & Audio**: IndexedDB, Web Audio API, `MediaRecorder`
- **Android Packaging & CI/CD**: Capacitor 7 + GitHub Actions

## Local Development

```bash
npm install
npm run dev
```

The development server starts on `http://localhost:3000`.

To type-check and build the production web bundle:

```bash
npm run lint
npm run build
```

## Android APK CI/CD & Releases

This repository includes a GitHub Actions workflow at `.github/workflows/android-apk.yml` that builds the Vite bundle, wraps it with Capacitor Android (`capacitor.config.json`), injects required audio permissions (`scripts/configure-android.mjs`), compiles an APK with Gradle, uploads build artifacts, and publishes GitHub Releases on version tags.

### Triggers

- **Push to `main` / Pull Request**: Type-checks, builds the web bundle (`dist/`), compiles a debug APK, and uploads both as workflow artifacts.
- **Push a version tag (`v*`, e.g., `v1.0.0`)**: Builds the APK and publishes a GitHub Release with the `.apk` attached and generated release notes.
- **Manual trigger (`workflow_dispatch`)**: Run from the **Actions** tab with an optional `version` input to publish a release.

### Optional Signed Release APK Secrets

Without signing secrets configured, the pipeline builds a **debug APK** so CI works out of the box. To produce a **signed release APK**, add these repository secrets under **Settings → Secrets and variables → Actions**:

| Secret Name | Description |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded `.jks` or `.keystore` file (`base64 -w 0 release.keystore`) |
| `ANDROID_KEYSTORE_PASSWORD` | Password for the keystore |
| `ANDROID_KEY_ALIAS` | Alias name of the signing key inside the keystore |
| `ANDROID_KEY_PASSWORD` | Password for the signing key |

### Release Example

```bash
git tag v1.0.0
git push origin v1.0.0
```

After the workflow completes, the APK will be attached under **Releases → v1.0.0**.

## Android Audio Recording Limitations

Starting with Android 10, the OS restricts third-party apps and WebViews from directly capturing cellular carrier call audio streams. Inside a web app or standard Capacitor WebView:

- Live recording captures microphone audio (and shared system/tab audio on desktop browsers that support `getDisplayMedia` with audio).
- Dual-voice capture on a phone typically requires speakerphone recording or importing audio files created by your device's built-in dialer or another supported VoIP recorder.

## License

Licensed under the [Apache License, Version 2.0](./LICENSE).

Copyright 2026 Thilina Jayawardana
