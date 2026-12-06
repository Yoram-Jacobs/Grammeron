import type {
  AppSettings,
  CheckTextRequest,
  CheckTextResponse,
  ConnectionTestResult,
  LanguageOption,
  OllamaPullProgress,
  OllamaStatus,
  SynthesizeSpeechRequest,
  SynthesizeSpeechResponse,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
  TranslateRequest,
  TranslateResponse,
} from './types';

export const DESKTOP_CHANNELS = {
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
} as const;

export type DesktopChannelMap = typeof DESKTOP_CHANNELS;

export interface GrammeronBridge {
  checkText: (request: CheckTextRequest) => Promise<CheckTextResponse>;
  translateText: (request: TranslateRequest) => Promise<TranslateResponse>;
  listCheckLanguages: (settings?: AppSettings) => Promise<LanguageOption[]>;
  getSettings: () => Promise<AppSettings>;
  saveSettings: (settings: AppSettings) => Promise<AppSettings>;
  testConnection: (
    target: 'check' | 'translate',
    settings: AppSettings,
  ) => Promise<ConnectionTestResult>;
  copyText: (text: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  getOllamaStatus: (baseUrl?: string) => Promise<OllamaStatus>;
  ensureOllamaRunning: (
    baseUrl?: string,
  ) => Promise<{ ok: boolean; status: OllamaStatus; message: string }>;
  installOllama: () => Promise<{ ok: boolean; message: string }>;
  pullOllamaModel: (
    model: string,
    baseUrl?: string,
  ) => Promise<{ ok: boolean; message: string }>;
  onOllamaPullProgress: (listener: (progress: OllamaPullProgress) => void) => () => void;
  transcribeAudio: (request: TranscribeAudioRequest) => Promise<TranscribeAudioResponse>;
  synthesizeSpeech?: (request: SynthesizeSpeechRequest) => Promise<SynthesizeSpeechResponse>;
}
