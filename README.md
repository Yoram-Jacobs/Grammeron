#  היי חבריי, 
פיתחתי אפליקציה שתעזור לכולנו להתגבר על מכשולי שפה. האפליקציה תומכת ב-17 שפות, כך שמאוד קל לעבוד איתה בכל מצב אפשרי. בגלל שרובנו לא שולטים בשפות זרות, האפליקציה הזאת יכולה לעזור לנו לשפר את הכתיבה. מאוד נוח לעבוד איתה כדי לכתוב פרומפטים למודלים של AI, למשל. 
 איך להתחיל? 
בהגדרות, יש לבחור את ספק המוח - מודל ה-AI שמבקר ובודק את הטקסט. רצוי לבחור ב-Gemini, Claude או Open AI. כל ספק כזה דורש מפתח API. לא צריך לשלם או לתת פרטי אשראי, הכל חינמי! (אנחנו אוהבים חינם...). כשבוחרים ספק יופיע קישור לדף בו יוצרים את המפתח. לוחצים על "Create API Key", מעתיקים ומדביקים אותו למקום המיועד בהגדרות של הבודק ושל המתרגם ולוחצים שמור. מי שהפרטיות חשובה לו או שעובד ללא אינטרנט יכול להתקין מודל AI מקומי שעובד על שרת מקומי של Ollama. כל זה קורה בצורה אוטומטית: ברגע שתבחרו, האפליקציה תוריד את ה-server של Ollama, תתקין את המודל שבחרתם, ותוכלו להתחיל לעבוד. בהצלחה! 

# גרמרון (Grammeron)

עוזר כתיבה שולחני עצמאי מקומי, בודק דקדוק ומתרגם עם עריכות מפורשות שאושרו על ידי המשתמש, הכתבה קולית וספקי בינה מלאכותית מקומיים או בענן הניתנים להגדרה.

- **17 שפות** עבור לוקליזציה של ממשק המשתמש, כללי כתיבה/דקדוק ותרגום (`אנגלית`, `עברית`, `ערבית`, `ספרדית`, `צרפתית`, `גרמנית`, `פורטוגלית`, `איטלקית`, `הולנדית`, `פולנית`, `רוסית`, `אוקראינית`, `יפנית`, `סינית`, `דנית`, `שוודית`, `תאילנדית`), עם תמיכה אוטומטית ב-RTL עבור עברית וערבית.
- **ארכיטקטורה ששמה את הפרטיות בראש סדר העדיפויות**: **מצב לא-מקוון בלבד** מובנה, הצפנת פרטי זיהוי במחזיק המפתחות של מערכת ההפעלה (`safeStorage`), רנדרר Electron במרחב מוגן (sandboxed), פיוזז (Fuses) נעולים של Electron, ואפשרויות בדיקה / Ollama מקומיות בלבד.
- **הכתבה קולית והקראה בקול (Read Aloud)**: הכתבת שמע ישירה והקראה בקול בכל אחת מ-17 השפות הן בעורך והן בחלונית התרגום (טקסט מקור ותרגום), עם **הדגשה וקו תחתון חי מתחת לכל מילה בזמן ההקראה**, **בקרת מהירות הקראה (`0.5×`–`2×`)** הנשמרת בין הפעלות, ומעבר אוטומטי ל-Cloud Neural TTS (`Google Gemini` / `OpenAI`) כאשר קול מערכת ההפעלה לשפה אינו מותקן מקומית.

### שימוש בהקראה בקול (Read Aloud)

1. **בעורך הכתיבה (כתיבה ובדיקה)** או **במתרגם (טקסט מקור ופלט מתורגם)**, לחץ על **הקראה** כדי להקריא את הטקסט בשפת היעד שנבחרה (או בזיהוי שפה אוטומטי).
2. **עקיבה והדגשה של מילים**: בזמן ההקראה כל מילה הנאמרת מודגשת ומסומנת בקו תחתון בזמן אמת ונגללת אוטומטית למרכז התצוגה — שימושי במיוחד ללימוד ותרגול שפות.
3. **שינוי מהירות ההקראה (`0.5×`–`2×`)**: בחר מהירות (`0.5×`, `0.75×`, `1×`, `1.25×`, `1.5×`, `1.75×`, `2×`) בתפריט שליד כפתור ההקראה; אפשר לשנות את המהירות גם תוך כדי ההקראה והבחירה נשמרת אוטומטית.
4. **תמיכה בכל השפות**: ב-Windows, macOS, Linux, Android ו-iOS האפליקציה משתמשת בקול המקומי של המכשיר, ואם שפה מסוימת אינה מותקנת במערכת, היא עוברת אוטומטית להקראה בענן באמצעות מפתח ה-API של **Google Gemini** או **OpenAI** שמוגדר בהגדרות.
5. לחץ על **עצור** בכל רגע כדי להפסיק את ההקראה.

---

## התקנה ב-Windows (x64)

הרץ פקודה יחידה זו ב-**PowerShell** (ללא צורך בהרשאות מנהל מערכת וללא הורדה ידנית של המאגר):

```powershell
irm https://raw.githubusercontent.com/Yoram-Jacobs/Grammeron/main/install.ps1 | iex
```

מה שהיא עושה:
- מורידה את הגרסה החדשה ביותר מתוך [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest)
- מאמתת את `SHA-256` מול הקובץ `SHA256SUMS.txt`
- מתקינה אל `%LOCALAPPDATA%\Grammeron` ויוצרת קיצורי דרך בשולחן העבודה ובתפריט ההתחלה (או מריצה את קובץ ההתקנה של NSIS כאשר הוא קיים)

 לחלופין, הורד את הארכיון באופן ידני מתוך [Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest), חלץ אותו, והרץ את `Grammeron.exe`.

> **הערת Windows SmartScreen:** גרסאות קוד פתוח לא חתומות עשויות להציג אזהרת SmartScreen בהפעלה הראשונה. לחץ על **מידע נוסף** -> **הפעל בכל זאת**, ובעת הצורך אמת את גיבוב (hash) ההורדה מול `SHA256SUMS.txt` (`Get-FileHash Grammeron-v1.0.0-win-x64.zip -Algorithm SHA256`).

---

## התקנה ב-macOS (Apple Silicon ו-Intel)

הרץ פקודה יחידה זו ב-**Terminal**:

```bash
curl -fsSL https://raw.githubusercontent.com/Yoram-Jacobs/Grammeron/main/install-mac.sh | bash
```

מה שהיא עושה:
- מורידה את קובץ ה-`.dmg` (או `.zip`) התואם ל-macOS מתוך [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) כאשר הוא מפורסם באמצעות GitHub Actions, מאמתת את `SHA-256`, ומתקינה את `Grammeron.app` אל תיקיית `/Applications`
- אם קובץ `.dmg` מוכן מראש עדיין אינו מצורף לגרסה, היא בונה בצורה נקייה את `Grammeron.app` בתוך `/Applications` בתוך תיקייה זמנית (דורש Node.js 20+) ומסירה את קבצי הבנייה הזמניים באופן אוטומטי

> **הערת macOS Gatekeeper:** אם מערכת ה-macOS מדווחת על מפתח לא מזוהה בגרסת קוד פתוח לא חתומה, לחץ לחיצה ימנית על **Grammeron.app** בתיקיית `/Applications` ובחר ב-**פתח**.

---

## התקנה ב-Linux (x64 AppImage / .deb)

הורד מתוך [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest):

- **Ubuntu / Debian (`.deb`):**
  ```bash
  sudo apt install ./Grammeron-*.deb
  ```
- **כל הפצת Linux (`AppImage`):**
  ```bash
  chmod +x Grammeron-*.AppImage
  ./Grammeron-*.AppImage
  ```

---

## התקנה ב-Android (קובץ APK)

הורד את קובץ ה-APK (`Grammeron-v1.0.2-android.apk` או הגרסה האחרונה) ישירות מתוך [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) בטלפון האנדרואיד שלך ופתח אותו להתקנה (אשר **התקנת אפליקציות לא מוכרות** בהגדרות כשתתבקש).

---

## התקנה ב-iPhone / iPad (קובץ IPA)

הורד את קובץ ה-IPA (`Grammeron-v1.0.2-ios-unsigned.ipa` או הגרסה החתומה) מתוך [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) והתקן אותו באמצעות [AltStore](https://altstore.io/) או [Sideloadly](https://sideloadly.io/) (או דרך TestFlight כאשר מוגדרת חתימת Apple Developer).

---

## אימות סכומי ביקורת (Checksums)

השווה את הקובץ שהורדת מול הקובץ המפורסם `SHA256SUMS.txt` בתוך [Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest):

```powershell
# Windows (PowerShell)
Get-FileHash .\Grammeron-v1.0.0-win-x64.zip -Algorithm SHA256
```

```bash
# macOS / Linux
shasum -a 256 -c SHA256SUMS.txt
```

---

## פיתוח ותיעוד

- [ארכיטקטורה ומונחי תחום](CONTEXT.md)
- [ארכיטקטורת אבטחה ומודל איומים](SECURITY.md)

```bash
npm ci
npm run typecheck
npm test
npm run start
```

---

# Grammeron

Local-first standalone desktop writing assistant, grammar checker, and translator with explicit user-approved edits, voice dictation, and configurable offline or cloud AI providers.

- **17 Languages** for UI localization, writing/grammar rules, and translation (`English`, `Hebrew`, `Arabic`, `Spanish`, `French`, `German`, `Portuguese`, `Italian`, `Dutch`, `Polish`, `Russian`, `Ukrainian`, `Japanese`, `Chinese`, `Danish`, `Swedish`, `Thai`), with automatic RTL support for Hebrew and Arabic.
- **Privacy-First Architecture**: Built-in **Offline-Only Mode**, OS keychain credential encryption (`safeStorage`), sandboxed Electron renderer, locked Electron Fuses, and local-only checking/Ollama options.
- **Voice Dictation & Read Aloud**: Direct audio dictation and multilingual Read Aloud across all 17 languages in both the editor and translation boxes (source and translated output), featuring **real-time word highlighting & underlining** synced to speech, **persisted speed control (`0.5×`–`2×`)**, and automatic fallback to Cloud Neural TTS (`Google Gemini` / `OpenAI`) when a local OS voice for a language is unavailable.

### Using Read Aloud (Text-to-Speech)

1. In the **Editor (Write & Check)** or **Translator (Source Text and Translated Output)**, click **Read Aloud** to hear the text spoken in the active language (with automatic script detection when set to Auto).
2. **Live Word Tracking**: While reading aloud, each spoken word is highlighted and underlined in real time and scrolled into view automatically to help with language learning.
3. **Reading Speed (`0.5×`–`2×`)**: Choose `0.5×`, `0.75×`, `1×`, `1.25×`, `1.5×`, `1.75×`, or `2×` from the selector beside **Read Aloud**. You can adjust speed even mid-playback, and your preference is saved automatically.
4. **All Languages Supported**: Grammeron uses native OS voices on Windows, macOS, Linux, Android, and iOS, and automatically falls back to **Google Gemini** or **OpenAI** Neural TTS when a local voice pack is not installed on your device (when configured in Settings and not in Offline-Only Mode).
5. Click **Stop** at any time to end playback.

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

## Install on Linux (x64 AppImage / .deb)

Download the package for your distro from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest):

- **Debian / Ubuntu (`.deb`):**
  ```bash
  sudo apt install ./Grammeron-*.deb
  ```
- **Universal Linux (`AppImage`):**
  ```bash
  chmod +x Grammeron-*.AppImage
  ./Grammeron-*.AppImage
  ```

---

## Install on Android (APK)

Download `Grammeron-v1.0.2-android.apk` (or the latest release `.apk`) directly from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) on your Android phone and open it to install (allow **Install unknown apps** when prompted).

---

## Install on iPhone / iPad (IPA)

Download `Grammeron-v1.0.2-ios-unsigned.ipa` (or signed `.ipa`) from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) and install it via [AltStore](https://altstore.io/) or [Sideloadly](https://sideloadly.io/) (or via TestFlight once Apple Developer signing secrets are configured in GitHub Secrets).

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
