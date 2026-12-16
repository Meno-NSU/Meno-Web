import { useEffect } from 'react';
import { X } from './icons.jsx';
import { useTranslation } from '../i18n.js';
import DialogSurface from './DialogSurface.jsx';
import './ConsentModal.css';

// Consent gate. «Продолжить» grants the improvement/analysis opt-in
// (MENO_IMPROVEMENT) — the chat itself is always stored so the user can return to
// it. «Не сейчас» defers: nothing is granted and the gate re-asks later.
//
// First appearance is blocking (dismissible=false): the only exits are the two
// buttons. Later re-prompts pass dismissible=true so X / Esc / backdrop quietly
// defer again — gentler than nagging with a hard wall every time.
export default function ConsentModal({ onContinue, onDefer, onClose, dismissible = false, saving = false, failed = false }) {
    const { t } = useTranslation();
    // On error allow leaving without inventing a decision or persisting a flag.
    const dismiss = saving ? null : failed ? onClose : dismissible ? onDefer : null;

    useEffect(() => {
        if (!dismiss) return undefined;
        const onKeyDown = (e) => { if (e.key === 'Escape') dismiss(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [dismiss]);

    return (
        <div
            className="consent-modal-overlay dialog-overlay"
            onMouseDown={dismiss ? (e) => { if (e.target === e.currentTarget) dismiss(); } : undefined}
        >
            <DialogSurface className="consent-modal-card" label={t('consentModalTitle')}>
                {(dismissible || failed) && (
                    <button
                        type="button"
                        className="btn-icon consent-modal-close dialog-close"
                        onClick={dismiss}
                        disabled={saving}
                        title={t('authClose')}
                        aria-label={t('authClose')}
                    >
                        <X size={20} />
                    </button>
                )}
                <h2 className="consent-modal-title">{t('consentModalTitle')}</h2>
                <p className="consent-modal-intro">
                    {t('consentModalIntroPrefix')}
                    <a href="/terms" target="_blank" rel="noopener noreferrer">
                        {t('consentModalTermsLink')}
                    </a>
                    {t('consentModalIntroMid')}
                    <a href="/privacy" target="_blank" rel="noopener noreferrer">
                        {t('consentModalPolicyLink')}
                    </a>
                    {t('consentModalIntroSuffix')}
                </p>
                <p className="consent-modal-grant">
                    {t('consentModalGrantPrefix')}
                    <a href="/consent" target="_blank" rel="noopener noreferrer">
                        {t('consentModalConsentLink')}
                    </a>
                    {t('consentModalGrantSuffix')}
                </p>
                {failed && <p className="consent-save-error" role="alert">{t('consentSaveFailed')}</p>}
                <div className="consent-modal-actions" aria-busy={saving}>
                    <button
                        type="button"
                        className="consent-modal-defer"
                        disabled={saving}
                        onClick={onDefer}
                    >
                        {t('consentModalDefer')}
                    </button>
                    <button
                        type="button"
                        className="consent-modal-continue dialog-action"
                        disabled={saving}
                        onClick={onContinue}
                    >
                        {t('consentModalContinue')}
                    </button>
                </div>
            </DialogSurface>
        </div>
    );
}
