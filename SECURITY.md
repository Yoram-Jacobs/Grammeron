# Grammeron Security Architecture & Threat Model

**Version:** 1.0 | **Date:** 2026-12-04

## 1. Security Architecture Overview

Grammeron is a local-first Electron desktop application built around strict process isolation, zero dynamic code execution, OS-backed credential encryption, and explicit user-approved AI network calls.

### Trust Boundaries

| Boundary | From | To | Controls |
|---|---|---|---|
| Renderer → Main IPC | Sandboxed React UI (`window.grammeron`) | Electron `ipcMain` (`main.ts`) | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, static `preload.ts` (`require("electron")` only), `assertTrustedIpcSender` checking `webContents` & `mainFrame` |
| Untrusted IPC Payloads → Providers | Renderer IPC arguments | Main validation (`ipcValidation.ts`) | Type/length caps (`MAX_TEXT_LENGTH`), protocol checks (`http`/`https`), Ollama model regex (`validateOllamaModelName`), `offlineOnly` loopback checks (`validateOllamaBaseUrl`), external host allowlist (`ALLOWED_EXTERNAL_HOSTS`) |
| Main Process → Local Disk | `settingsStore.ts` | `grammeron-settings.json` | OS keychain encryption (`electron.safeStorage`) for all provider keys, `0o600` file permissions on temp atomic writes, secrets omitted from plain preferences JSON |
| Main Process → External Providers | Provider adapters (`electron/providers/*`) | Cloud LLM / LT / DeepL APIs | Hard `offlineOnly` enforcement across check, translate, test, and Ollama routes; `OpenRouter` key check via `/auth/key`; zero unauthenticated remote calls |
| OS / Packager → Runtime Binary | `Grammeron.exe` + `app.asar` | Chromium / V8 / Node runtime | Electron Fuses locked (`runAsNode: false`, `enableNodeOptionsEnvironmentVariable: false`, `enableNodeCliInspectArguments: false`, `enableCookieEncryption: true`, `enableEmbeddedAsarIntegrityValidation: true`, `onlyLoadAppFromAsar: true`), `devTools: !app.isPackaged`, `--screenshot` and `VITE_DEV_SERVER_URL` disabled in packaged builds |

### STRIDE Mitigations

- **Spoofing:** Every `ipcMain.handle` route verifies `event.sender === mainWindow.webContents` and `event.senderFrame === mainWindow.webContents.mainFrame`. Remote connections require non-empty API keys before issuing requests.
- **Tampering:** ASAR integrity validation and `onlyLoadAppFromAsar` Electron Fuses prevent unsigned resource tampering inside `resources/app.asar`.
- **Repudiation / Unexpected Egress:** Explicit **Offline-Only Mode** blocks all non-loopback check, translation, connection-test, Ollama install, and cloud STT requests.
- **Information Disclosure:** Provider API keys are encrypted via Chromium/OS `safeStorage` before hitting disk; errors surface concise status codes rather than raw stack traces or tokens.
- **Denial of Service:** Request timeouts (`createLinkedAbortController`), bounded text/audio payload validation, and webview attachment prevention (`will-attach-webview`).
- **Elevation of Privilege:** Full Electron sandbox (`sandbox: true`, `nodeIntegration: false`, `will-navigate` locked, `setWindowOpenHandler` deny), `requestedExecutionLevel: "asInvoker"`, and `runAsNode`/`NODE_OPTIONS`/`--inspect` fuses disabled.

---

## 2. Google Safe Browsing, Chrome Download Warnings & Microsoft SmartScreen Trust

Unsigned desktop executables downloaded from browsers or Google Drive trigger **Google Safe Browsing** ("uncommonly downloaded / may be dangerous") and **Microsoft Defender SmartScreen** warnings even when the binary is clean, because both systems rely on **cryptographic publisher identity (Authenticode signature) and download reputation**:

1. **Remove heuristic AV triggers (Done in code):**
   - Eliminated `new Function(...)` dynamic evaluation from `electron/providers/stt.ts`.
   - Locked Electron Security Fuses in `electron-builder.json` (`runAsNode: false`, `NODE_OPTIONS` disabled, `ASAR` integrity validation).
   - Replaced the generic Electron icon with a dedicated custom icon (`build/icon.ico`) and added publisher/copyright metadata (`electron-builder.json`).
   - Generated `SHA256SUMS.txt` alongside packaged releases for integrity verification.

2. **Sign releases with a trusted Windows Authenticode certificate (External CI/Release requirement):**
   - Obtain an **OV/EV Code Signing Certificate** (or **Microsoft Azure Trusted Signing** / DigiCert / Sectigo hardware/cloud HSM key).
   - Provide `CSC_LINK` + `CSC_KEY_PASSWORD` (or Azure Trusted Signing credentials) to `electron-builder` during `package:win`.
   - Note: `verifyUpdateCodeSignature` should only be skipped for local unsigned builds; enable full signing for public distribution.

3. **Register reputation with Google & Microsoft before public release:**
   - **Google:** Verify domain ownership in **Google Search Console** for your download host and review/appeal any Safe Browsing flags via Search Console & Google Safe Browsing false-positive reporting.
   - **Microsoft:** Submit signed binaries (or SHA-256 + installer) through the **Microsoft Security Intelligence Software Developer portal** for SmartScreen clearance.

---

## 3. Dependency Hygiene & Reporting Vulnerabilities

- Run `npm audit` and `npm test -- --run` (which includes `tests/security.test.ts` and `tests/preloadSandbox.test.ts`) before every release.
- Never commit API keys, certificates (`.pfx`, `.p12`), or user settings dumps.
