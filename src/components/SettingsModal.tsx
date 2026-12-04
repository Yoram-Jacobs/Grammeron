import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Play,
  Shield,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { HowToUseModal } from './HowToUseModal';
import { formatConnectionTestResult, getUiStrings, type UiStrings } from '../shared/i18n';
import {
  CHECK_PROVIDER_REGISTRY,
  getCheckProvider,
  getTranslateProvider,
  TRANSLATE_PROVIDER_REGISTRY,
  type ProviderFieldConfig,
} from '../shared/providerRegistry';
import type {
  AppSettings,
  CheckProviderId,
  ConnectionTestResult,
  OllamaPullProgress,
  OllamaStatus,
  TranslateProviderId,
} from '../shared/types';

export interface SettingsModalProps {
  isOpen: boolean;
  settings: AppSettings;
  onSave: (next: AppSettings) => Promise<void>;
  onClose: () => void;
  onTestConnection: (
    target: 'check' | 'translate',
    draftSettings: AppSettings,
  ) => Promise<ConnectionTestResult>;
  onOpenExternal?: (url: string) => Promise<boolean>;
  onGetOllamaStatus?: (baseUrl?: string) => Promise<OllamaStatus>;
  onEnsureOllamaRunning?: (
    baseUrl?: string,
  ) => Promise<{ ok: boolean; status: OllamaStatus; message: string }>;
  onInstallOllama?: () => Promise<{ ok: boolean; message: string }>;
  onPullOllamaModel?: (
    model: string,
    baseUrl?: string,
  ) => Promise<{ ok: boolean; message: string }>;
  onOllamaPullProgress?: (listener: (progress: OllamaPullProgress) => void) => () => void;
  uiStrings?: UiStrings;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  onSave,
  onClose,
  onTestConnection,
  onOpenExternal,
  onGetOllamaStatus,
  onEnsureOllamaRunning,
  onInstallOllama,
  onPullOllamaModel,
  onOllamaPullProgress,
  uiStrings,
}) => {
  const t = uiStrings ?? getUiStrings('en');
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [testingCheck, setTestingCheck] = useState(false);
  const [testingTranslate, setTestingTranslate] = useState(false);
  const [checkTestResult, setCheckTestResult] = useState<ConnectionTestResult | null>(null);
  const [translateTestResult, setTranslateTestResult] = useState<ConnectionTestResult | null>(null);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus | null>(null);
  const [ollamaBusy, setOllamaBusy] = useState<string | null>(null);
  const [ollamaNotice, setOllamaNotice] = useState<string | null>(null);
  const [pullProgress, setPullProgress] = useState<OllamaPullProgress | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(settings);
      setCheckTestResult(null);
      setTranslateTestResult(null);
      setOllamaNotice(null);
      setPullProgress(null);
      setGuideOpen(false);
    }
  }, [isOpen, settings]);

  useEffect(() => {
    if (!isOpen || !onOllamaPullProgress) return;
    return onOllamaPullProgress((progress) => {
      setPullProgress(progress);
    });
  }, [isOpen, onOllamaPullProgress]);

  useEffect(() => {
    if (!isOpen || draft.checkProvider !== 'local-ollama' || !onGetOllamaStatus) return;
    let cancelled = false;
    const syncOllama = async () => {
      const status = await onGetOllamaStatus(draft.localOllamaUrl);
      if (cancelled) return;
      setOllamaStatus(status);
      if (status.installed && !status.running && onEnsureOllamaRunning) {
        setOllamaBusy('Starting Ollama…');
        const ensured = await onEnsureOllamaRunning(draft.localOllamaUrl);
        if (!cancelled) {
          setOllamaStatus(ensured.status);
          setOllamaNotice(ensured.ok ? null : ensured.message);
          setOllamaBusy(null);
        }
      }
    };
    void syncOllama();
    return () => {
      cancelled = true;
    };
  }, [isOpen, draft.checkProvider, draft.localOllamaUrl, onGetOllamaStatus, onEnsureOllamaRunning]);

  if (!isOpen) return null;

  const updateField = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (target: 'check' | 'translate') => {
    if (target === 'check') {
      setTestingCheck(true);
      setCheckTestResult(null);
      try {
        const res = await onTestConnection('check', draft);
        setCheckTestResult(res);
      } finally {
        setTestingCheck(false);
      }
    } else {
      setTestingTranslate(true);
      setTranslateTestResult(null);
      try {
        const res = await onTestConnection('translate', draft);
        setTranslateTestResult(res);
      } finally {
        setTestingTranslate(false);
      }
    }
  };

  const activeCheckDesc = getCheckProvider(draft.checkProvider);
  const activeTranslateDesc = getTranslateProvider(draft.translateProvider);

  const renderStandardProviderFields = (
    idPrefix: string,
    noticeKey?: keyof UiStrings,
    defaultBaseUrl?: string,
    fields?: ProviderFieldConfig,
  ) => {
    const noticeText = noticeKey ? t[noticeKey] : null;
    if (!noticeText && !fields) return null;

    const modelLabel = fields?.modelLabelPrefix
      ? `${fields.modelLabelPrefix} ${t.modelLabel}`
      : t.modelLabel;
    const baseKeyLabel = fields?.apiKeyOptional
      ? t.apiKeyOptionalLabel
      : fields?.apiKeyLabelPrefix
        ? `${fields.apiKeyLabelPrefix} ${t.apiKeyLabel}`
        : t.apiKeyLabel;
    const keyLabel = fields?.sharedWithChecker
      ? `${baseKeyLabel} (${t.sharedWithChecker})`
      : baseKeyLabel;

    return (
      <div className="provider-subfields">
        {typeof noticeText === 'string' && (
          <p className="provider-notice">
            {noticeText}
            {defaultBaseUrl ? (
              <>
                {' '}
                (<code>{defaultBaseUrl}</code>)
              </>
            ) : null}
          </p>
        )}
        {fields && (fields.urlField || fields.modelField) && (
          <div className="form-row-2">
            {fields.urlField && (
              <div className="form-field">
                <label htmlFor={`${idPrefix}-url`}>{t.baseUrlLabel}</label>
                <input
                  id={`${idPrefix}-url`}
                  type="url"
                  className="text-input"
                  placeholder={fields.urlPlaceholder}
                  value={draft[fields.urlField]}
                  onChange={(e) => updateField(fields.urlField!, e.target.value)}
                />
              </div>
            )}
            {fields.modelField && (
              <div className="form-field">
                <label htmlFor={`${idPrefix}-model`}>{modelLabel}</label>
                <input
                  id={`${idPrefix}-model`}
                  type="text"
                  className="text-input"
                  placeholder={fields.modelPlaceholder}
                  value={draft[fields.modelField]}
                  onChange={(e) => updateField(fields.modelField!, e.target.value)}
                />
              </div>
            )}
            {!fields.urlField && fields.apiKeyField && (
              <div className="form-field">
                <label htmlFor={`${idPrefix}-key`}>{keyLabel}</label>
                <input
                  id={`${idPrefix}-key`}
                  type="password"
                  className="text-input"
                  placeholder={fields.apiKeyPlaceholder}
                  value={draft[fields.apiKeyField]}
                  onChange={(e) => updateField(fields.apiKeyField!, e.target.value)}
                />
              </div>
            )}
          </div>
        )}
        {fields && fields.urlField && fields.apiKeyField && (
          <div className="form-field">
            <label htmlFor={`${idPrefix}-key`}>{keyLabel}</label>
            <input
              id={`${idPrefix}-key`}
              type="password"
              className="text-input"
              placeholder={fields.apiKeyPlaceholder}
              value={draft[fields.apiKeyField]}
              onChange={(e) => updateField(fields.apiKeyField!, e.target.value)}
            />
          </div>
        )}
        {fields?.keyHelp && (
          <div className="api-key-guide">
            <span>{String(t[fields.keyHelp.hintKey])} </span>
            <button
              type="button"
              className="btn-inline-link"
              onClick={() => void onOpenExternal?.(fields.keyHelp!.linkUrl)}
            >
              {fields.keyHelp.linkLabel} <ExternalLink size={12} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2 id="settings-modal-title">{t.settingsTitle}</h2>
            <p className="modal-subtitle">{t.settingsSubtitle}</p>
          </div>
          <div className="modal-header-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setGuideOpen(true)}
            >
              <BookOpen size={14} aria-hidden="true" />
              <span>{t.howToUse}</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={onClose}
              aria-label="Close settings"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <fieldset className="settings-section">
            <legend className="settings-legend">
              <Shield size={15} aria-hidden="true" />
              <span>{t.privacyHeading}</span>
            </legend>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={draft.offlineOnly}
                onChange={(e) => updateField('offlineOnly', e.target.checked)}
              />
              <div>
                <strong>{t.offlineOnlyMode}</strong>
                <p className="help-text">
                  {t.offlineOnlyDesc}
                </p>
              </div>
            </label>

            {draft.offlineOnly && (
              <div className="inline-warning">
                <WifiOff size={15} aria-hidden="true" />
                <span>
                  Offline-Only Mode is active. External checking and translation requests are disabled.
                </span>
              </div>
            )}
          </fieldset>

          <fieldset className="settings-section">
            <legend className="settings-legend">{t.grammarProviderHeading}</legend>

            <div className="form-field">
              <label htmlFor="settings-check-provider">{t.activeChecker}</label>
              <select
                id="settings-check-provider"
                className="select-control"
                value={draft.checkProvider}
                onChange={(e) =>
                  updateField('checkProvider', e.target.value as CheckProviderId)
                }
              >
                {CHECK_PROVIDER_REGISTRY.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {String(t[provider.labelKey])}
                  </option>
                ))}
              </select>
            </div>

            {!activeCheckDesc.customPanel &&
              renderStandardProviderFields(
                `check-${activeCheckDesc.id}`,
                activeCheckDesc.noticeKey,
                activeCheckDesc.defaultBaseUrl,
                activeCheckDesc.fields,
              )}

            {draft.checkProvider === 'languagetool-custom' && (
              <div className="provider-subfields">
                <div className="form-field">
                  <label htmlFor="lt-custom-url">LanguageTool Base URL</label>
                  <input
                    id="lt-custom-url"
                    type="url"
                    className="text-input"
                    placeholder="http://localhost:8010/v2"
                    value={draft.languageToolCustomUrl}
                    onChange={(e) => updateField('languageToolCustomUrl', e.target.value)}
                  />
                </div>
                <div className="form-row-2">
                  <div className="form-field">
                    <label htmlFor="lt-username">Username (optional)</label>
                    <input
                      id="lt-username"
                      type="text"
                      className="text-input"
                      value={draft.languageToolUsername}
                      onChange={(e) => updateField('languageToolUsername', e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="lt-apikey">API Key (optional)</label>
                    <input
                      id="lt-apikey"
                      type="password"
                      className="text-input"
                      value={draft.languageToolApiKey}
                      onChange={(e) => updateField('languageToolApiKey', e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            {draft.checkProvider === 'local-ollama' && (
              <div className="provider-subfields">
                <p className="provider-notice">
                  100% free &amp; private on-device AI via Ollama. Recommended:{' '}
                  <code>qwen2.5:3b</code> (best accuracy &amp; JSON reliability on CPU),{' '}
                  <code>llama3.2:3b</code>, or <code>gemma3:1b</code> (ultra-lightweight). Works
                  even in Offline-Only Mode on <code>localhost</code>.
                </p>
                <div className="form-row-2">
                  <div className="form-field">
                    <label htmlFor="local-ollama-model">Model</label>
                    <select
                      id="local-ollama-model"
                      className="select-control"
                      value={draft.localOllamaModel}
                      onChange={(e) => updateField('localOllamaModel', e.target.value)}
                    >
                      <option value="qwen2.5:3b">
                        qwen2.5:3b — Qwen 2.5 3B (Recommended: Accurate &amp; Fast)
                      </option>
                      <option value="llama3.2:3b">
                        llama3.2:3b — Llama 3.2 3B (Strong English)
                      </option>
                      <option value="gemma3:1b">
                        gemma3:1b — Gemma 3 1B (Ultra-lightweight CPU)
                      </option>
                      <option value="gemma3:4b">
                        gemma3:4b — Gemma 3 4B (High accuracy, slow on CPU)
                      </option>
                      {!['gemma3:1b', 'gemma3:4b', 'qwen2.5:3b', 'llama3.2:3b'].includes(
                        draft.localOllamaModel,
                      ) && (
                        <option value={draft.localOllamaModel}>{draft.localOllamaModel}</option>
                      )}
                    </select>
                  </div>
                  <div className="form-field">
                    <label htmlFor="local-ollama-url">Ollama Base URL</label>
                    <input
                      id="local-ollama-url"
                      type="url"
                      className="text-input"
                      placeholder="http://localhost:11434/v1"
                      value={draft.localOllamaUrl}
                      onChange={(e) => updateField('localOllamaUrl', e.target.value)}
                    />
                  </div>
                </div>

                {ollamaStatus && (
                  <div className="ollama-manager-box">
                    <div className="ollama-status-row">
                      <span className="ollama-status-text">
                        {ollamaStatus.running ? (
                          <>
                            <CheckCircle2 size={14} className="status-ok-icon" aria-hidden="true" />
                            <span>Ollama is running</span>
                          </>
                        ) : ollamaStatus.installed ? (
                          <span>Ollama is installed (not running yet)</span>
                        ) : (
                          <span>Ollama is not installed on this computer</span>
                        )}
                      </span>

                      <div className="ollama-action-group">
                        {!ollamaStatus.installed && onInstallOllama && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={Boolean(ollamaBusy)}
                            onClick={async () => {
                              setOllamaBusy('Installing Ollama…');
                              setOllamaNotice(null);
                              const res = await onInstallOllama();
                              setOllamaNotice(res.message);
                              if (onGetOllamaStatus) {
                                setOllamaStatus(await onGetOllamaStatus(draft.localOllamaUrl));
                              }
                              setOllamaBusy(null);
                            }}
                          >
                            <Download size={13} aria-hidden="true" />
                            <span>Install Ollama</span>
                          </button>
                        )}

                        {ollamaStatus.installed && !ollamaStatus.running && onEnsureOllamaRunning && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={Boolean(ollamaBusy)}
                            onClick={async () => {
                              setOllamaBusy('Starting Ollama…');
                              const res = await onEnsureOllamaRunning(draft.localOllamaUrl);
                              setOllamaStatus(res.status);
                              setOllamaNotice(res.message);
                              setOllamaBusy(null);
                            }}
                          >
                            <Play size={13} aria-hidden="true" />
                            <span>Start Ollama</span>
                          </button>
                        )}

                        {ollamaStatus.running &&
                          !ollamaStatus.models.some(
                            (m) =>
                              m === draft.localOllamaModel ||
                              m.startsWith(`${draft.localOllamaModel}:`),
                          ) &&
                          onPullOllamaModel && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={Boolean(ollamaBusy)}
                              onClick={async () => {
                                setOllamaBusy(`Downloading ${draft.localOllamaModel}…`);
                                setPullProgress({
                                  model: draft.localOllamaModel,
                                  status: 'Starting download…',
                                });
                                const res = await onPullOllamaModel(
                                  draft.localOllamaModel,
                                  draft.localOllamaUrl,
                                );
                                setOllamaNotice(res.message);
                                if (onGetOllamaStatus) {
                                  setOllamaStatus(await onGetOllamaStatus(draft.localOllamaUrl));
                                }
                                setOllamaBusy(null);
                              }}
                            >
                              <Download size={13} aria-hidden="true" />
                              <span>Download {draft.localOllamaModel}</span>
                            </button>
                          )}
                      </div>
                    </div>

                    {ollamaStatus.running &&
                      ollamaStatus.models.some(
                        (m) =>
                          m === draft.localOllamaModel ||
                          m.startsWith(`${draft.localOllamaModel}:`),
                      ) && (
                        <p className="ollama-model-ready">
                          Model <code>{draft.localOllamaModel}</code> is downloaded and ready.
                        </p>
                      )}

                    {pullProgress && ollamaBusy && (
                      <div className="ollama-progress">
                        <span>
                          {pullProgress.status}
                          {typeof pullProgress.percent === 'number'
                            ? ` (${pullProgress.percent}%)`
                            : ''}
                        </span>
                        {typeof pullProgress.percent === 'number' && (
                          <div className="progress-track">
                            <div
                              className="progress-fill"
                              style={{ width: `${pullProgress.percent}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {ollamaBusy && !pullProgress && (
                      <p className="ollama-busy-text">
                        <Loader2 size={13} className="spin" aria-hidden="true" />
                        <span>{ollamaBusy}</span>
                      </p>
                    )}

                    {ollamaNotice && <p className="ollama-notice-text">{ollamaNotice}</p>}
                  </div>
                )}
              </div>
            )}

            {/* Standard checker fields rendered declaratively above */}

            <div className="test-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleTest('check')}
                disabled={testingCheck}
              >
                {testingCheck ? <Loader2 size={14} className="spin" /> : null}
                <span>{t.testCheckerConnection}</span>
              </button>
              {checkTestResult && (
                <span className={`test-result ${checkTestResult.ok ? 'ok' : 'fail'}`}>
                  {checkTestResult.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                  <span>{formatConnectionTestResult(checkTestResult, t)}</span>
                </span>
              )}
            </div>
          </fieldset>

          <fieldset className="settings-section">
            <legend className="settings-legend">{t.translationProviderHeading}</legend>

            <div className="form-field">
              <label htmlFor="settings-translate-provider">{t.activeTranslator}</label>
              <select
                id="settings-translate-provider"
                className="select-control"
                value={draft.translateProvider}
                onChange={(e) =>
                  updateField('translateProvider', e.target.value as TranslateProviderId)
                }
              >
                {TRANSLATE_PROVIDER_REGISTRY.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {String(t[provider.labelKey])}
                  </option>
                ))}
              </select>
            </div>

            {!activeTranslateDesc.customPanel &&
              renderStandardProviderFields(
                `trans-${activeTranslateDesc.id}`,
                activeTranslateDesc.noticeKey,
                activeTranslateDesc.defaultBaseUrl,
                activeTranslateDesc.fields,
              )}

            {draft.translateProvider === 'local-ollama-translate' && (
              <div className="provider-subfields">
                <p className="provider-notice">
                  {t.ollamaTranslateNotice} (<code>{draft.localOllamaModel}</code> —{' '}
                  <code>{draft.localOllamaUrl}</code>)
                </p>
              </div>
            )}

            {draft.translateProvider === 'mymemory-public' && (
              <div className="provider-subfields">
                <p className="provider-notice">
                  Public service: source text is sent to{' '}
                  <code>https://api.mymemory.translated.net</code> only when you click{' '}
                  <em>Translate</em>. Requires an explicit source language (auto-detect is not
                  supported). Availability and privacy are controlled by MyMemory.
                </p>
                <div className="form-field">
                  <label htmlFor="mymemory-email">Contact Email (optional, raises daily quota)</label>
                  <input
                    id="mymemory-email"
                    type="email"
                    className="text-input"
                    placeholder="optional@example.com"
                    value={draft.myMemoryEmail}
                    onChange={(e) => updateField('myMemoryEmail', e.target.value)}
                  />
                </div>
              </div>
            )}

            {draft.translateProvider === 'libretranslate' && (
              <div className="provider-subfields">
                <div className="form-row-2">
                  <div className="form-field">
                    <label htmlFor="lt-trans-url">LibreTranslate URL</label>
                    <input
                      id="lt-trans-url"
                      type="url"
                      className="text-input"
                      placeholder="http://localhost:5000"
                      value={draft.libreTranslateUrl}
                      onChange={(e) => updateField('libreTranslateUrl', e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="lt-trans-key">API Key (optional)</label>
                    <input
                      id="lt-trans-key"
                      type="password"
                      className="text-input"
                      value={draft.libreTranslateApiKey}
                      onChange={(e) => updateField('libreTranslateApiKey', e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            {draft.translateProvider === 'deepl' && (
              <div className="provider-subfields">
                <div className="form-row-2">
                  <div className="form-field">
                    <label htmlFor="deepl-mode">DeepL Plan</label>
                    <select
                      id="deepl-mode"
                      className="select-control"
                      value={draft.deepLMode}
                      onChange={(e) =>
                        updateField('deepLMode', e.target.value === 'pro' ? 'pro' : 'free')
                      }
                    >
                      <option value="free">DeepL API Free (api-free.deepl.com)</option>
                      <option value="pro">DeepL API Pro (api.deepl.com)</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label htmlFor="deepl-key">DeepL API Key</label>
                    <input
                      id="deepl-key"
                      type="password"
                      className="text-input"
                      value={draft.deepLApiKey}
                      onChange={(e) => updateField('deepLApiKey', e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Standard translator fields rendered declaratively above */}

            <div className="test-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleTest('translate')}
                disabled={testingTranslate}
              >
                {testingTranslate ? <Loader2 size={14} className="spin" /> : null}
                <span>{t.testTranslatorConnection}</span>
              </button>
              {translateTestResult && (
                <span className={`test-result ${translateTestResult.ok ? 'ok' : 'fail'}`}>
                  {translateTestResult.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                  <span>{formatConnectionTestResult(translateTestResult, t)}</span>
                </span>
              )}
            </div>
          </fieldset>

          <fieldset className="settings-section">
            <legend className="settings-legend">{t.editorPrefsHeading}</legend>
            <div className="form-field">
              <label htmlFor="settings-font-size">{t.editorTextSize}</label>
              <select
                id="settings-font-size"
                className="select-control"
                value={draft.editorFontSize}
                onChange={(e) =>
                  updateField(
                    'editorFontSize',
                    e.target.value as 'small' | 'medium' | 'large',
                  )
                }
              >
                <option value="small">{t.sizeSmall}</option>
                <option value="medium">{t.sizeMedium}</option>
                <option value="large">{t.sizeLarge}</option>
              </select>
            </div>
          </fieldset>

          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? t.saving : t.saveSettings}
            </button>
          </div>
        </form>
      </div>
      <HowToUseModal isOpen={guideOpen} onClose={() => setGuideOpen(false)} uiStrings={t} />
    </div>
  );
};
