# היי חבריי,

גרמרון היא אפליקציה שנועדה להתגבר על מכשולי שפה. האפליקציה תומכת ב-24 שפות.בגלל שרובנו לא שולטים בשפות זרות, האפליקציה הזאת יכולה לעזור לנו לתקשר עם דוברי שפות זרות מרוב המדינות בעולם ולשפר את הכתיבה והניסוח.

איך להתחיל?
 גרמרון תומכת בכל מערכות ההפעלה של מחשבים ושל מכשירים ניידים. הורידו את קובץ ההתקנה המתאים למכשירכם מ https://github.com/Yoram-Jacobs/Grammeron/releases/latest והתקינו אותו.  
בהגדרות, יש לבחור את ספק המוח, כלומר מודל ה-AI שמבקר ובודק את הטקסט. רצוי לבחור ב-Gemini, Claude או OpenAI (במחשב ובטלפון). כל ספק כזה דורש מפתח API, וב-Gemini או Groq אפשר להתחיל עם חשבון חינמי בלי למסור פרטי אשראי (אנחנו אוהבים חינם...). כשבוחרים ספק יופיע קישור לדף שבו יוצרים את המפתח. לוחצים על "Create API Key", מעתיקים ומדביקים אותו למקום המיועד בהגדרות של הבודק ושל המתרגם ולוחצים שמור. מי שהפרטיות חשובה לו או שעובד ללא אינטרנט יכול להפעיל במחשב השולחני מודל AI מקומי על שרת של Ollama: ברגע שתבחרו באפשרות זו, האפליקציה תוריד את השרת של Ollama, תתקין את המודל שבחרתם, ותוכלו להתחיל לעבוד. בהצלחה!

---

## גרמרון (Grammeron)

עוזר כתיבה, בדיקת דקדוק ותרגום למחשב ולנייד (Windows, macOS, Linux, Android ו-iOS) עם עריכות מאושרות בידי המשתמש, הכתבה קולית והקראה בקול. מפתחות ה-API נשמרים מוצפנים במחזיק המפתחות של מערכת ההפעלה (`safeStorage`), ובמצב לא מקוון האפליקציה חוסמת כל תעבורה חיצונית.

- תומכת ב-24 שפות בממשק, בבדיקת הכתיבה ובתרגום (`אנגלית`, `עברית`, `ערבית`, `אמהרית`, `נפאלית`, `קוריאנית`, `סינהלית`, `טמילית`, `פיליפינית`, `וייטנאמית`, `ספרדית`, `צרפתית`, `גרמנית`, `פורטוגלית`, `איטלקית`, `הולנדית`, `פולנית`, `רוסית`, `אוקראינית`, `יפנית`, `סינית`, `דנית`, `שוודית`, `תאילנדית`), עם יישור אוטומטי מימין לשמאל עבור עברית וערבית.
- עובדת גם ללא חיבור לרשת באמצעות בודק מקומי, הכתבת Whisper מקומית במחשב ומודלים של Ollama, או אונליין עם Google Gemini, Groq, OpenRouter, Claude, OpenAI, LanguageTool, DeepL ו-MyMemory.
- כוללת הכתבה קולית מהמיקרופון והקראה בקול (`0.5×` עד `2×`) בעורך ובמתרגם, עם סימון וקו תחתון חי מתחת לכל מילה בזמן שהיא נאמרת.

### שימוש בהקראה בקול

אפשר להאזין לכל טקסט בעורך הכתיבה או בכל אחת משתי תיבות המתרגם (טקסט מקור ופלט מתורגם). לחצו על **הקראה** כדי להתחיל, ועל **עצור** כדי להפסיק. בזמן ההשמעה כל מילה מודגשת ומסומנת בקו תחתון ונגללת אוטומטית למרכז המסך כדי להקל על תרגול ולימוד שפות.

התפריט שליד כפתור ההקראה מאפשר לבחור מהירות בין `0.5×` ל-`2×` גם תוך כדי השמעה, והבחירה נשמרת אוטומטית. במחשב ובטלפון האפליקציה משתמשת תחילה בקולות המותקנים במכשיר, ואם לשפה מסוימת אין קול מקומי, היא עוברת אוטומטית להקראה בענן דרך מפתח ה-API של Gemini או OpenAI שהוגדר בהגדרות (כשאינכם במצב לא מקוון).

### התקנה ב-Windows (x64)

הריצו פקודה זו ב-PowerShell (ללא צורך בהרשאות מנהל וללא הורדה ידנית של המאגר):

```powershell
irm https://raw.githubusercontent.com/Yoram-Jacobs/Grammeron/main/install.ps1 | iex
```

הסקריפט מוריד את הגרסה העדכנית מתוך [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest), מאמת את גיבוב `SHA-256` מול קובץ הסכומים המתאים, ומתקין את האפליקציה לתיקייה `%LOCALAPPDATA%\Grammeron` עם קיצורי דרך בשולחן העבודה ובתפריט ההתחלה. לחלופין אפשר להוריד את `Grammeron-1.0.2-x64-Setup.exe` או `Grammeron-1.0.2-x64-Portable.exe` ידנית מתוך [Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest).

> גרסאות קוד פתוח שאינן חתומות עלולות להציג אזהרת Windows SmartScreen בהפעלה הראשונה. לחצו על **מידע נוסף** ואז על **הפעל בכל זאת**, ותוכלו לאמת את ההורדה מול `SHA256SUMS-win.txt` באמצעות `Get-FileHash .\Grammeron-1.0.2-x64-Setup.exe -Algorithm SHA256`.

### התקנה ב-macOS (Apple Silicon ו-Intel)

הריצו פקודה זו ב-Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/Yoram-Jacobs/Grammeron/main/install-mac.sh | bash
```

הסקריפט מוריד את קובץ ה-`.dmg` או `.zip` התואם מ-[GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest), מאמת את `SHA-256`, ומתקין את `Grammeron.app` לתיקייה `/Applications`. אם אין חבילה מוכנה לגרסה, הסקריפט בונה את האפליקציה בתיקייה זמנית (נדרש Node.js 20+) ומוחק את קובצי הבנייה בסיום.

> אם macOS מתריעה על מפתח לא מזוהה בהפעלה הראשונה, לחצו לחיצה ימנית על **Grammeron.app** בתוך `/Applications` ובחרו **פתח**.

### התקנה ב-Linux (x64 AppImage / .deb)

הורידו את החבילה המתאימה מתוך [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest):

- Ubuntu / Debian (`.deb`):
  ```bash
  sudo apt install ./Grammeron-*.deb
  ```
- כל הפצת Linux (`AppImage`):
  ```bash
  chmod +x Grammeron-*.AppImage
  ./Grammeron-*.AppImage
  ```

### התקנה ב-Android וב-iPhone / iPad

- **Android (`.apk`)**: הורידו את `Grammeron-v1.0.2-android.apk` (או את גרסת ה-APK האחרונה) מ-[GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) בטלפון ופתחו אותו להתקנה (אשרו התקנה ממקורות לא מוכרים כשתתבקשו).
- **iPhone / iPad (`.ipa` או Xcode)**: Apple אינה מאפשרת לפתוח קובץ `.ipa` לא חתום ישירות מהדפדפן או מאפליקציית הקבצים ב-iPhone. כדי להריץ על iPhone, חברו את המכשיר ל-Mac עם Xcode והריצו `npm run open:ios` (ובחרו Team תחת Signing & Capabilities), או הורידו את `Grammeron-v1.0.2-ios-unsigned.ipa` מ-[GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) וחתמו/התקינו דרך [AltStore](https://altstore.io/) או [Sideloadly](https://sideloadly.io/) (או דרך TestFlight כאשר מוגדרים מפתחות Apple Developer).

### אימות סכומי ביקורת

השוו את הקובץ שהורדתם מול קובץ ה-`SHA256SUMS-*.txt` המתאים לפלטפורמה מתוך [Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest):

```powershell
# Windows (PowerShell)
Get-FileHash .\Grammeron-1.0.2-x64-Setup.exe -Algorithm SHA256
```

```bash
# macOS / Linux
shasum -a 256 -c SHA256SUMS-linux.txt
```

### פיתוח ותיעוד

- [ארכיטקטורה ומונחי תחום](CONTEXT.md)
- [ארכיטקטורת אבטחה ומודל איומים](SECURITY.md)

```bash
npm ci
npm run typecheck
npm test
npm run start
```

---

## Grammeron (English)

Grammeron is a writing assistant, grammar checker, and translator for Windows, macOS, Linux, Android, and iOS. It applies edits only when you confirm them, encrypts API keys in your OS keychain (`safeStorage`), and includes an Offline-Only Mode that blocks every external network request.

- Supports 24 languages across the interface, grammar checks, and translation (`English`, `Hebrew`, `Arabic`, `Amharic`, `Nepali`, `Korean`, `Sinhala`, `Tamil`, `Filipino`, `Vietnamese`, `Spanish`, `French`, `German`, `Portuguese`, `Italian`, `Dutch`, `Polish`, `Russian`, `Ukrainian`, `Japanese`, `Chinese`, `Danish`, `Swedish`, `Thai`), switching automatically to right-to-left layout for Hebrew and Arabic.
- Runs offline with a built-in checker, local Whisper dictation, and desktop Ollama models, or online with Google Gemini, Groq, OpenRouter, Anthropic Claude, OpenAI, LanguageTool, DeepL, and MyMemory.
- Supports voice dictation and Read Aloud (`0.5×` to `2×` speed) in both the editor and the translator, with live word highlighting and underlining.

### Using Read Aloud

You can listen to any text in the Editor or either pane of the Translator (Source Text or Translated Output). Press **Read Aloud** to start and **Stop** to finish. Each word is underlined and scrolled into view as it is spoken, which helps when checking phrasing or practicing a new language.

Use the speed selector beside the button (`0.5×` to `2×`) to change playback speed before or during reading; Grammeron saves your speed preference automatically. On desktop and mobile, Read Aloud uses your device's local voices first and falls back to Gemini or OpenAI voices when a language is missing locally (as long as a key is configured and Offline-Only Mode is off).

### Install on Windows (x64)

Run this command in PowerShell (no admin rights and no manual download needed):

```powershell
irm https://raw.githubusercontent.com/Yoram-Jacobs/Grammeron/main/install.ps1 | iex
```

The script fetches the latest release from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest), verifies its `SHA-256` checksum, and installs Grammeron to `%LOCALAPPDATA%\Grammeron` with Desktop and Start Menu shortcuts. You can also download `Grammeron-1.0.2-x64-Setup.exe` or `Grammeron-1.0.2-x64-Portable.exe` manually from [Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest).

> Unsigned open-source builds may show a Windows SmartScreen prompt on first launch. Click **More info**, then **Run anyway**, and compare your download against `SHA256SUMS-win.txt` with `Get-FileHash .\Grammeron-1.0.2-x64-Setup.exe -Algorithm SHA256`.

### Install on macOS (Apple Silicon and Intel)

Run this command in Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/Yoram-Jacobs/Grammeron/main/install-mac.sh | bash
```

The script downloads the matching `.dmg` or `.zip` from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest), verifies its `SHA-256` hash, and installs `Grammeron.app` to `/Applications`. If no prebuilt `.dmg` is attached yet, it builds `Grammeron.app` in a temporary directory (requires Node.js 20+) and removes temporary files afterward.

> If macOS warns about an unidentified developer on an unsigned build, right-click **Grammeron.app** in `/Applications` and select **Open**.

### Install on Linux (x64 AppImage / .deb)

Download the package for your distribution from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest):

- Debian / Ubuntu (`.deb`):
  ```bash
  sudo apt install ./Grammeron-*.deb
  ```
- Universal Linux (`AppImage`):
  ```bash
  chmod +x Grammeron-*.AppImage
  ./Grammeron-*.AppImage
  ```

### Install on Android and iPhone / iPad

- **Android (`.apk`)**: Download `Grammeron-v1.0.2-android.apk` (or the latest release APK) directly from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) on your phone and open it to install (allow **Install unknown apps** if prompted).
- **iPhone / iPad (`.ipa` or Xcode)**: iOS blocks opening an unsigned `.ipa` directly from Safari or the Files app. To run Grammeron on an iPhone, connect the phone to a Mac with Xcode and run `npm run open:ios` (selecting your Apple ID team under **Signing & Capabilities**), or download `Grammeron-v1.0.2-ios-unsigned.ipa` from [GitHub Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest) and sign/install it with [AltStore](https://altstore.io/) or [Sideloadly](https://sideloadly.io/) (or via TestFlight once Apple Developer signing secrets are configured).

### Verify checksums

Compare your download against the matching `SHA256SUMS-*.txt` file in [Releases](https://github.com/Yoram-Jacobs/Grammeron/releases/latest):

```powershell
# Windows (PowerShell)
Get-FileHash .\Grammeron-1.0.2-x64-Setup.exe -Algorithm SHA256
```

```bash
# macOS / Linux
shasum -a 256 -c SHA256SUMS-linux.txt
```

### Development and documentation

- [Architecture and domain terminology](CONTEXT.md)
- [Security architecture and threat model](SECURITY.md)

```bash
npm ci
npm run typecheck
npm test
npm run start
```
