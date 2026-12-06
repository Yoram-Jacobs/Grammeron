import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { extractContextWindow } from '../shared/textEngine';
import { getUiStrings, type UiStrings } from '../shared/i18n';
import { resolveTextPresentation } from '../shared/languages';
import type { CheckIssue, IssueCategory, ProviderError } from '../shared/types';

export interface IssueSidebarProps {
  text: string;
  issues: CheckIssue[];
  selectedIssueId: string | null;
  onSelectIssue: (issueId: string) => void;
  onAcceptSuggestion: (issueId: string, replacement: string) => void;
  onDismissIssue: (issueId: string) => void;
  onApplyAll: () => void;
  isChecking: boolean;
  hasCheckedOnce: boolean;
  lastProviderLabel: string | null;
  detectedLanguageLabel: string | null;
  warnings: string[];
  checkError: ProviderError | null;
  onRetryCheck: () => void;
  onSwitchToLocalOffline: () => void;
  onOpenSettings: () => void;
  uiStrings?: UiStrings;
}

const CATEGORY_LABELS: Record<IssueCategory, string> = {
  spelling: 'Spelling',
  grammar: 'Grammar',
  punctuation: 'Punctuation',
  style: 'Style & Clarity',
  synonym: 'Synonyms',
};

const CATEGORY_ORDER: IssueCategory[] = ['spelling', 'grammar', 'punctuation', 'style', 'synonym'];

export const IssueSidebar: React.FC<IssueSidebarProps> = ({
  text,
  issues,
  selectedIssueId,
  onSelectIssue,
  onAcceptSuggestion,
  onDismissIssue,
  onApplyAll,
  isChecking,
  hasCheckedOnce,
  lastProviderLabel,
  detectedLanguageLabel,
  warnings,
  checkError,
  onRetryCheck,
  onSwitchToLocalOffline,
  onOpenSettings,
  uiStrings,
}) => {
  const t = uiStrings ?? getUiStrings('en');
  const [activeFilter, setActiveFilter] = useState<'all' | IssueCategory>('all');

  const openIssues = useMemo(() => issues.filter((item) => item.status === 'open'), [issues]);
  const handledCount = useMemo(
    () => issues.filter((item) => item.status === 'accepted' || item.status === 'dismissed').length,
    [issues],
  );
  const staleCount = useMemo(() => issues.filter((item) => item.status === 'stale').length, [issues]);

  const countsByCategory = useMemo(() => {
    const counts: Record<IssueCategory, number> = {
      spelling: 0,
      grammar: 0,
      punctuation: 0,
      style: 0,
      synonym: 0,
    };
    for (const issue of openIssues) {
      counts[issue.category] += 1;
    }
    return counts;
  }, [openIssues]);

  const filteredIssues = useMemo(() => {
    if (activeFilter === 'all') return openIssues;
    return openIssues.filter((item) => item.category === activeFilter);
  }, [openIssues, activeFilter]);

  const applicableCount = useMemo(
    () => openIssues.filter((item) => item.replacements.length > 0).length,
    [openIssues],
  );

  return (
    <aside className="issue-sidebar" aria-label="Suggestions and issues">
      <div className="sidebar-header">
        <div>
          <h2 className="sidebar-title">{t.suggestions}</h2>
          {lastProviderLabel && !isChecking && !checkError && (
            <p className="sidebar-subtitle">
              Checked via {lastProviderLabel}
              {detectedLanguageLabel ? ` · ${detectedLanguageLabel}` : ''}
            </p>
          )}
        </div>
        {applicableCount > 0 && !isChecking && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onApplyAll}
            title="Apply the top suggestion for every open issue that has a replacement"
          >
            <CheckCheck size={14} aria-hidden="true" />
            <span>
              {t.applyAll} ({applicableCount})
            </span>
          </button>
        )}
      </div>

      {isChecking && (
        <div className="state-card state-loading" role="status" aria-live="polite">
          <Loader2 size={22} className="spin" aria-hidden="true" />
          <h3>Checking your text…</h3>
          <p>Analyzing spelling, grammar, punctuation, and clarity.</p>
        </div>
      )}

      {!isChecking && checkError && (
        <div className="state-card state-error" role="alert">
          <div className="state-icon-row">
            <AlertTriangle size={20} aria-hidden="true" />
            <h3>
              {checkError.code === 'not_configured'
                ? t.errProviderNotConfigured
                : checkError.code === 'unsupported_language'
                  ? t.errUnsupportedLang
                  : checkError.code === 'offline_mode'
                    ? t.errOfflineActive
                    : t.errCheckFailed}
            </h3>
          </div>
          <p>{checkError.message}</p>
          {checkError.actionHint && <p className="state-hint">{checkError.actionHint}</p>}
          <div className="state-actions">
            {checkError.code !== 'empty_text' && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onRetryCheck}>
                <RefreshCw size={14} aria-hidden="true" />
                <span>{t.retry}</span>
              </button>
            )}
            {(checkError.code === 'network_error' ||
              checkError.code === 'rate_limited' ||
              checkError.code === 'offline_mode' ||
              checkError.code === 'not_configured') && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onSwitchToLocalOffline}
              >
                <ShieldAlert size={14} aria-hidden="true" />
                <span>{t.useOfflineChecker}</span>
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenSettings}>
              <Settings size={14} aria-hidden="true" />
              <span>{t.settings}</span>
            </button>
          </div>
        </div>
      )}

      {!isChecking && !checkError && !hasCheckedOnce && (
        <div className="state-card state-empty">
          <Sparkles size={22} aria-hidden="true" />
          <h3>{t.readyTitle}</h3>
          <p>{t.readyBody}</p>
        </div>
      )}

      {!isChecking && !checkError && hasCheckedOnce && openIssues.length === 0 && (
        <div className="state-card state-success" role="status">
          <CheckCircle2 size={24} aria-hidden="true" />
          <h3>{handledCount > 0 ? t.allIssuesResolved : t.noIssuesTitle}</h3>
          <p>{t.noIssuesBody}</p>
        </div>
      )}

      {!isChecking && staleCount > 0 && (
        <div className="notice-banner" role="status">
          <span>
            {staleCount} previous suggestion{staleCount === 1 ? ' was' : 's were'} invalidated by manual edits. Click <strong>Check Text</strong> to refresh.
          </span>
        </div>
      )}

      {!isChecking && warnings.length > 0 && (
        <div className="notice-banner" role="note">
          {warnings.map((warn, idx) => (
            <p key={idx}>{warn}</p>
          ))}
        </div>
      )}

      {!isChecking && openIssues.length > 0 && (
        <>
          <div className="filter-tabs" role="tablist" aria-label="Filter suggestions by category">
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'all'}
              className={`filter-chip ${activeFilter === 'all' ? 'active' : ''}`}
              onClick={() => setActiveFilter('all')}
            >
              {t.filterAll} ({openIssues.length})
            </button>
            {CATEGORY_ORDER.map((category) => {
              const catLabel =
                category === 'spelling'
                  ? t.catSpelling
                  : category === 'grammar'
                    ? t.catGrammar
                    : category === 'punctuation'
                      ? t.catPunctuation
                      : category === 'style'
                        ? t.catStyle
                        : t.catSynonym;
              return (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={activeFilter === category}
                className={`filter-chip category-chip-${category} ${
                  activeFilter === category ? 'active' : ''
                }`}
                onClick={() => setActiveFilter(category)}
              >
                {catLabel} ({countsByCategory[category]})
              </button>
              );
            })}
          </div>

          <div className="issues-list" role="list">
            {filteredIssues.length === 0 ? (
              <p className="empty-filter-note">No open issues in this category.</p>
            ) : (
              filteredIssues.map((issue) => {
                const ctx = extractContextWindow(text, issue.offset, issue.length, 22);
                const snippetPresentation = resolveTextPresentation(
                  '',
                  `${ctx.prefix}${issue.originalText}${ctx.suffix}`,
                );
                const isSelected = issue.id === selectedIssueId;
                const primaryReplacement = issue.replacements[0];

                return (
                  <article
                    key={issue.id}
                    role="listitem"
                    className={`issue-card category-${issue.category} ${isSelected ? 'selected' : ''}`}
                    onClick={() => onSelectIssue(issue.id)}
                  >
                    <div className="issue-card-top">
                      <span className={`category-badge category-${issue.category}`}>
                        {CATEGORY_LABELS[issue.category]}
                      </span>
                      <span className="issue-rule-id" title={issue.ruleDescription}>
                        {issue.shortMessage || issue.ruleDescription}
                      </span>
                    </div>

                    <div
                      className="issue-context-snippet"
                      dir={snippetPresentation.dir}
                      lang={snippetPresentation.lang}
                    >
                      {ctx.clippedStart && <span className="ctx-ellipsis">…</span>}
                      <span className="ctx-plain">{ctx.prefix}</span>
                      <mark className={`ctx-target category-${issue.category}`}>
                        {ctx.target || '(missing)'}
                      </mark>
                      <span className="ctx-plain">{ctx.suffix}</span>
                      {ctx.clippedEnd && <span className="ctx-ellipsis">…</span>}
                    </div>

                    <p className="issue-message">{issue.message}</p>

                    {issue.replacements.length > 0 ? (
                      <div className="replacement-pills" aria-label="Suggested replacements">
                        {issue.replacements.map((rep, rIdx) => (
                          <button
                            key={`${issue.id}-rep-${rIdx}`}
                            type="button"
                            className={`replacement-pill category-${issue.category}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onAcceptSuggestion(issue.id, rep);
                            }}
                          >
                            {rep === ' ' ? '(single space)' : rep === '' ? '(remove)' : rep}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="no-replacement-note">
                        No automatic replacement available — edit directly or dismiss.
                      </p>
                    )}

                    <div className="issue-card-actions">
                      {primaryReplacement !== undefined && (
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAcceptSuggestion(issue.id, primaryReplacement);
                          }}
                        >
                          <Check size={13} aria-hidden="true" />
                          <span>Accept</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDismissIssue(issue.id);
                        }}
                      >
                        <X size={13} aria-hidden="true" />
                        <span>Dismiss</span>
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </>
      )}
    </aside>
  );
};
