import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  Menu,
  session,
  shell,
  type MenuItemConstructorOptions,
} from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  dispatchCheckText,
  dispatchListCheckLanguages,
  dispatchTestConnection,
  dispatchTranslateText,
} from './providers';
import {
  ensureOllamaRunning,
  getOllamaStatus,
  installOllama,
  isLoopbackOllamaUrl,
  pullOllamaModel,
} from './providers/ollamaManager';
import { dispatchCloudSynthesizeSpeech } from './providers/cloudTts';
import { dispatchTranscribeAudio } from './providers/stt';
import { DESKTOP_CHANNELS } from '../src/shared/desktopContract';
import { getUiStrings, type UiLanguageCode } from '../src/shared/i18n';
import {
  sanitizeSettings,
  validateCheckTextRequest,
  validateCopyText,
  validateExternalOpenUrl,
  validateOllamaBaseUrl,
  validateOllamaModelName,
  validateTestTarget,
  validateSynthesizeSpeechRequest,
  validateTranscribeAudioRequest,
  validateTranslateRequest,
} from './ipcValidation';
import { getInMemorySettings, loadSettings, saveSettings } from './settingsStore';

function parseScreenshotArg(argv: string[]): { enabled: boolean; outputPath: string } {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--screenshot') {
      const next = argv[i + 1];
      const out =
        next && !next.startsWith('--')
          ? path.resolve(next)
          : path.join(process.cwd(), 'screenshot.png');
      return { enabled: true, outputPath: out };
    }
    if (arg.startsWith('--screenshot=')) {
      const value = arg.slice('--screenshot='.length).trim();
      const out = value ? path.resolve(value) : path.join(process.cwd(), 'screenshot.png');
      return { enabled: true, outputPath: out };
    }
  }
  return { enabled: false, outputPath: '' };
}

const screenshotMode = app.isPackaged
  ? { enabled: false, outputPath: '' }
  : parseScreenshotArg(process.argv);

let mainWindow: BrowserWindow | null = null;

function applyLocalizedAppMenu(uiLanguage: UiLanguageCode): void {
  const t = getUiStrings(uiLanguage);
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const, label: t.menuQuit },
            ],
          },
        ]
      : []),
    {
      label: t.menuFile,
      submenu: [
        process.platform === 'darwin'
          ? { role: 'close', label: t.menuClose }
          : { role: 'quit', label: t.menuQuit },
      ],
    },
    {
      label: t.menuEdit,
      submenu: [
        { role: 'undo', label: t.undo },
        { role: 'redo', label: t.redo },
        { type: 'separator' },
        { role: 'cut', label: t.menuCut },
        { role: 'copy', label: t.copy },
        { role: 'paste', label: t.menuPaste },
        { role: 'selectAll', label: t.menuSelectAll },
      ],
    },
    {
      label: t.menuView,
      submenu: [
        { role: 'reload', label: t.menuReload },
        { type: 'separator' },
        { role: 'resetZoom', label: t.menuResetZoom },
        { role: 'zoomIn', label: t.menuZoomIn },
        { role: 'zoomOut', label: t.menuZoomOut },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t.menuFullscreen },
      ],
    },
    {
      label: t.menuWindow,
      submenu: [
        { role: 'minimize', label: t.menuMinimize },
        { role: 'close', label: t.menuClose },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  mainWindow?.setTitle(`Grammeron — ${t.subtitle}`);
}

async function createMainWindow(): Promise<void> {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 780,
    minHeight: 580,
    title: 'Grammeron',
    backgroundColor: '#fcfbf8',
    show: !screenshotMode.enabled,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
      backgroundThrottling: screenshotMode.enabled ? false : true,
    },
  });

  mainWindow = win;

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const currentUrl = win.webContents.getURL();
    if (targetUrl !== currentUrl) {
      event.preventDefault();
    }
  });

  const devUrl = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL;
  if (devUrl && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(devUrl)) {
    await win.loadURL(devUrl);
  } else {
    const indexPath = path.join(__dirname, '../../dist/index.html');
    await win.loadFile(indexPath);
  }

  if (screenshotMode.enabled) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const image = await win.webContents.capturePage();
    await fs.mkdir(path.dirname(screenshotMode.outputPath), { recursive: true });
    await fs.writeFile(screenshotMode.outputPath, image.toPNG());
    app.quit();
  }
}

let activeCheckController: AbortController | null = null;

function assertTrustedIpcSender(event: Electron.IpcMainInvokeEvent): void {
  if (
    !mainWindow ||
    event.sender !== mainWindow.webContents ||
    event.senderFrame !== mainWindow.webContents.mainFrame
  ) {
    throw new Error('Untrusted IPC sender.');
  }
}

function handleTrustedIpc<Args extends unknown[], R>(
  channel: string,
  handler: (event: Electron.IpcMainInvokeEvent, ...args: Args) => Promise<R> | R,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedIpcSender(event);
    return handler(event, ...(args as Args));
  });
}

function registerIpcHandlers(): void {
  handleTrustedIpc(DESKTOP_CHANNELS.getSettings, async () => {
    return loadSettings();
  });

  handleTrustedIpc(DESKTOP_CHANNELS.saveSettings, async (_event, rawSettings: unknown) => {
    const sanitized = sanitizeSettings(rawSettings);
    const saved = await saveSettings(sanitized);
    applyLocalizedAppMenu(saved.uiLanguage);
    if (
      (saved.checkProvider === 'local-ollama' ||
        saved.translateProvider === 'local-ollama-translate') &&
      isLoopbackOllamaUrl(saved.localOllamaUrl)
    ) {
      void ensureOllamaRunning(saved.localOllamaUrl);
    }
    return saved;
  });

  handleTrustedIpc(DESKTOP_CHANNELS.listCheckLanguages, async (_event, rawSettings: unknown) => {
    const effective = rawSettings ? sanitizeSettings(rawSettings) : getInMemorySettings();
    return dispatchListCheckLanguages(effective);
  });

  handleTrustedIpc(DESKTOP_CHANNELS.checkText, async (_event, payload: unknown) => {
    const validated = validateCheckTextRequest(payload);
    if (!validated.ok) {
      return {
        ok: false,
        providerId: getInMemorySettings().checkProvider,
        providerLabel: 'Input Validation',
        isExternal: false,
        issues: [],
        error: {
          code: 'validation_error',
          message: validated.message,
        },
      };
    }

    const effective = validated.value.settings ?? (await loadSettings());
    activeCheckController?.abort();
    const controller = new AbortController();
    activeCheckController = controller;
    try {
      return await dispatchCheckText(
        validated.value.text,
        validated.value.language,
        effective,
        fetch,
        controller.signal,
      );
    } finally {
      if (activeCheckController === controller) {
        activeCheckController = null;
      }
    }
  });

  handleTrustedIpc(DESKTOP_CHANNELS.translateText, async (_event, payload: unknown) => {
    const validated = validateTranslateRequest(payload);
    if (!validated.ok) {
      return {
        ok: false,
        providerId: getInMemorySettings().translateProvider,
        providerLabel: 'Input Validation',
        isExternal: false,
        sourceLang: '',
        targetLang: '',
        error: {
          code: 'validation_error',
          message: validated.message,
        },
      };
    }

    const effective = validated.value.settings ?? (await loadSettings());
    return dispatchTranslateText(
      validated.value.text,
      validated.value.sourceLang,
      validated.value.targetLang,
      effective,
    );
  });

  handleTrustedIpc(
    DESKTOP_CHANNELS.testConnection,
    async (_event, target: unknown, rawSettings: unknown) => {
      if (!validateTestTarget(target)) {
        return {
          ok: false,
          providerLabel: 'Validation',
          message: 'Unknown provider test target.',
        };
      }
      const effective = rawSettings ? sanitizeSettings(rawSettings) : await loadSettings();
      return dispatchTestConnection(target, effective);
    },
  );

  handleTrustedIpc(DESKTOP_CHANNELS.copyText, (_event, rawText: unknown) => {
    const validated = validateCopyText(rawText);
    if (!validated) {
      return false;
    }
    clipboard.writeText(validated);
    return true;
  });

  handleTrustedIpc(DESKTOP_CHANNELS.openExternal, async (_event, rawUrl: unknown) => {
    const validatedUrl = validateExternalOpenUrl(rawUrl);
    if (!validatedUrl) {
      return false;
    }
    await shell.openExternal(validatedUrl);
    return true;
  });

  handleTrustedIpc(DESKTOP_CHANNELS.ollamaStatus, async (_event, rawBaseUrl: unknown) => {
    const { offlineOnly } = getInMemorySettings();
    const validatedUrl = validateOllamaBaseUrl(rawBaseUrl, offlineOnly);
    if (!validatedUrl) {
      return { installed: false, running: false, models: [] };
    }
    return getOllamaStatus(validatedUrl);
  });

  handleTrustedIpc(DESKTOP_CHANNELS.ollamaEnsure, async (_event, rawBaseUrl: unknown) => {
    const { offlineOnly } = getInMemorySettings();
    const validatedUrl = validateOllamaBaseUrl(rawBaseUrl, offlineOnly);
    if (!validatedUrl) {
      return {
        ok: false,
        status: { installed: false, running: false, models: [] },
        message: 'Invalid or blocked Ollama URL under current security settings.',
      };
    }
    return ensureOllamaRunning(validatedUrl);
  });

  handleTrustedIpc(DESKTOP_CHANNELS.ollamaInstall, async () => {
    if (getInMemorySettings().offlineOnly) {
      return { ok: false, message: 'Disable Offline-Only Mode before installing Ollama.' };
    }
    return installOllama();
  });

  handleTrustedIpc(
    DESKTOP_CHANNELS.ollamaPull,
    async (event, rawModel: unknown, rawBaseUrl: unknown) => {
      const model = validateOllamaModelName(rawModel);
      if (!model) {
        return { ok: false, message: 'Invalid Ollama model name.' };
      }
      const { offlineOnly } = getInMemorySettings();
      const validatedUrl = validateOllamaBaseUrl(rawBaseUrl, offlineOnly);
      if (!validatedUrl) {
        return { ok: false, message: 'Invalid or blocked Ollama URL under current security settings.' };
      }
      return pullOllamaModel(model, validatedUrl, (progress) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(DESKTOP_CHANNELS.ollamaPullProgress, progress);
        }
      });
    },
  );

  handleTrustedIpc(DESKTOP_CHANNELS.transcribeAudio, async (_event, payload: unknown) => {
    const validated = validateTranscribeAudioRequest(payload);
    if (!validated.ok) {
      return {
        ok: false,
        providerLabel: 'Input Validation',
        error: { code: 'validation_error', message: validated.message },
      };
    }
    const effective = validated.value.settings ?? (await loadSettings());
    return dispatchTranscribeAudio(validated.value, effective);
  });

  handleTrustedIpc(DESKTOP_CHANNELS.synthesizeSpeech, async (_event, payload: unknown) => {
    const validated = validateSynthesizeSpeechRequest(payload);
    if (!validated.ok) {
      return {
        ok: false,
        providerLabel: 'Input Validation',
        error: { code: 'validation_error', message: validated.message },
      };
    }
    const effective = validated.value.settings ?? (await loadSettings());
    const cloudRes = await dispatchCloudSynthesizeSpeech(validated.value, effective);
    if (cloudRes) {
      return cloudRes;
    }
    return {
      ok: false,
      providerLabel: 'Cloud TTS',
      error: {
        code: 'not_configured',
        message: 'No cloud TTS API key is configured.',
      },
    };
  });
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    return permission === 'media' && webContents === mainWindow?.webContents;
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media' && webContents === mainWindow?.webContents) {
      callback(true);
      return;
    }
    callback(false);
  });

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none';",
        ],
        'X-Content-Type-Options': ['nosniff'],
      },
    });
  });

  const loaded = await loadSettings();
  if (
    (loaded.checkProvider === 'local-ollama' ||
      loaded.translateProvider === 'local-ollama-translate') &&
    isLoopbackOllamaUrl(loaded.localOllamaUrl)
  ) {
    void ensureOllamaRunning(loaded.localOllamaUrl);
  }
  registerIpcHandlers();
  await createMainWindow();
  applyLocalizedAppMenu(loaded.uiLanguage);

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0 && !mainWindow) {
      await createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  mainWindow = null;
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
