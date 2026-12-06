import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopChannelMap, GrammeronBridge } from '../src/shared/desktopContract';
import type { OllamaPullProgress } from '../src/shared/types';

export type GrammeronApi = GrammeronBridge;

// Sandboxed Electron preload scripts cannot require relative modules at runtime.
// Typing against DesktopChannelMap enforces exact channel string parity at compile time.
const CHANNELS: DesktopChannelMap = {
  checkText: 'grammeron:check-text',
  translateText: 'grammeron:translate-text',
  listCheckLanguages: 'grammeron:list-check-languages',
  getSettings: 'grammeron:get-settings',
  saveSettings: 'grammeron:save-settings',
  testConnection: 'grammeron:test-connection',
  copyText: 'grammeron:copy-text',
  openExternal: 'grammeron:open-external',
  ollamaStatus: 'grammeron:ollama-status',
  ollamaEnsure: 'grammeron:ollama-ensure',
  ollamaInstall: 'grammeron:ollama-install',
  ollamaPull: 'grammeron:ollama-pull',
  ollamaPullProgress: 'grammeron:ollama-pull-progress',
  transcribeAudio: 'grammeron:transcribe-audio',
  synthesizeSpeech: 'grammeron:synthesize-speech',
};

const api: GrammeronBridge = {
  checkText: (request) => ipcRenderer.invoke(CHANNELS.checkText, request),
  translateText: (request) => ipcRenderer.invoke(CHANNELS.translateText, request),
  listCheckLanguages: (settings) => ipcRenderer.invoke(CHANNELS.listCheckLanguages, settings),
  getSettings: () => ipcRenderer.invoke(CHANNELS.getSettings),
  saveSettings: (settings) => ipcRenderer.invoke(CHANNELS.saveSettings, settings),
  testConnection: (target, settings) => ipcRenderer.invoke(CHANNELS.testConnection, target, settings),
  copyText: (text) => ipcRenderer.invoke(CHANNELS.copyText, text),
  openExternal: (url) => ipcRenderer.invoke(CHANNELS.openExternal, url),
  getOllamaStatus: (baseUrl) => ipcRenderer.invoke(CHANNELS.ollamaStatus, baseUrl),
  ensureOllamaRunning: (baseUrl) => ipcRenderer.invoke(CHANNELS.ollamaEnsure, baseUrl),
  installOllama: () => ipcRenderer.invoke(CHANNELS.ollamaInstall),
  pullOllamaModel: (model, baseUrl) => ipcRenderer.invoke(CHANNELS.ollamaPull, model, baseUrl),
  onOllamaPullProgress: (listener) => {
    const handler = (_event: unknown, progress: OllamaPullProgress) => listener(progress);
    ipcRenderer.on(CHANNELS.ollamaPullProgress, handler);
    return () => {
      ipcRenderer.removeListener(CHANNELS.ollamaPullProgress, handler);
    };
  },
  transcribeAudio: (request) => ipcRenderer.invoke(CHANNELS.transcribeAudio, request),
  synthesizeSpeech: (request) => ipcRenderer.invoke(CHANNELS.synthesizeSpeech, request),
};

contextBridge.exposeInMainWorld('grammeron', api);
