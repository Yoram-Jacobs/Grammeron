# Grammeron

Local-first standalone desktop writing assistant, grammar checker, and translator with explicit user-approved edits, voice dictation, and configurable offline or cloud AI providers.

- **17 Languages** for UI localization, writing/grammar rules, and translation (`English`, `Hebrew`, `Arabic`, `Spanish`, `French`, `German`, `Portuguese`, `Italian`, `Dutch`, `Polish`, `Russian`, `Ukrainian`, `Japanese`, `Chinese`, `Danish`, `Swedish`, `Thai`), with automatic RTL support for Hebrew and Arabic.
- **Privacy-First Architecture**: Built-in **Offline-Only Mode**, OS keychain credential encryption (`safeStorage`), sandboxed Electron renderer, locked Electron Fuses, and local-only checking/Ollama options.
- **Voice Dictation**: Direct audio dictation in both the editor and translation pane.

---

## Install on Windows (x64)

Run this single command in **PowerShell** (no admin rights and no manual repo download needed):

```powershell
irm https://raw.githubusercontent.com/Yoram-Jacobs/Grammeron/main/install.ps1 | iex
```

What it does:
- Downloads the latest release from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest)
- Verifies `SHA-256` against `SHA256SUMS.txt`
- Installs to `%LOCALAPPDATA%\Grammeron` and creates Desktop & Start Menu shortcuts (or runs the NSIS setup executable when present)

Or download the archive manually from [Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest), extract it, and run `Grammeron.exe`.

> **Windows SmartScreen note:** Unsigned open-source builds may show a SmartScreen warning on first run. Click **More info** -> **Run anyway**, and optionally verify the download hash against `SHA256SUMS.txt` (`Get-FileHash Grammeron-v1.0.0-win-x64.zip -Algorithm SHA256`).

---

## Install on macOS (Apple Silicon & Intel)

Run this single command in **Terminal**:

```bash
curl -fsSL https://raw.githubusercontent.com/Yoram-Jacobs/Grammeron/main/install-mac.sh | bash
```

What it does:
- Downloads the matching macOS `.dmg` (or `.zip`) from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) when published via GitHub Actions, verifies `SHA-256`, and installs `Grammeron.app` to `/Applications`
- If a prebuilt `.dmg` is not yet attached to a release, cleanly builds `Grammeron.app` into `/Applications` inside a temporary folder (requires Node.js 20+) and removes temporary build files automatically

> **macOS Gatekeeper note:** If macOS reports an unidentified developer on an unsigned open-source build, right-click **Grammeron.app** in `/Applications` and choose **Open**.

---

## Verify Checksums

Compare your downloaded file against the published `SHA256SUMS.txt` in [Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest):

```powershell
# Windows (PowerShell)
Get-FileHash .\Grammeron-v1.0.0-win-x64.zip -Algorithm SHA256
```

```bash
# macOS / Linux
shasum -a 256 -c SHA256SUMS.txt
```

---

## Development & Documentation

- [Architecture & Domain Terminology](CONTEXT.md)
- [Security Architecture & Threat Model](SECURITY.md)

```bash
npm ci
npm run typecheck
npm test
npm run start
```
