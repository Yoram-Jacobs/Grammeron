import React from 'react';
import { BookOpen, X } from 'lucide-react';
import { getUiStrings, type UiStrings } from '../shared/i18n';

export interface HowToUseModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiStrings?: UiStrings;
}

export const HowToUseModal: React.FC<HowToUseModalProps> = ({ isOpen, onClose, uiStrings }) => {
  if (!isOpen) return null;
  const t = uiStrings ?? getUiStrings('en');

  return (
    <div
      className="modal-backdrop guide-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-to-use-title"
    >
      <div className="modal-card guide-modal-card">
        <div className="modal-header">
          <div className="guide-title-row">
            <BookOpen size={18} aria-hidden="true" />
            <div>
              <h2 id="how-to-use-title" className="modal-title">
                {t.guideTitle}
              </h2>
              <p className="modal-subtitle">{t.guideSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close How to Use guide"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body guide-steps">
          <section className="guide-step">
            <h3>{t.guideStep1Title}</h3>
            <ol>
              {t.guideStep1Items.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ol>
          </section>

          <section className="guide-step">
            <h3>{t.guideStep2Title}</h3>
            <ol>
              {t.guideStep2Items.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ol>
          </section>

          <section className="guide-step">
            <h3>{t.guideStep3Title}</h3>
            <ol>
              {t.guideStep3Items.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ol>
          </section>

          <section className="guide-step">
            <h3>{t.guideStep4Title}</h3>
            <p>{t.guideStep4Body}</p>
          </section>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t.gotIt}
          </button>
        </div>
      </div>
    </div>
  );
};
