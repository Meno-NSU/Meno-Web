import { useEffect, useRef, useState } from 'react';
import { X, ArrowLeft, ChevronRight, ExternalLink } from './icons.jsx';
import { useTranslation } from '../i18n.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import DialogSurface from './DialogSurface.jsx';
import './SettingsModal.css';

const DOC_LINKS = [
    { href: '/privacy', key: 'consentReadPrivacy' },
    { href: '/terms', key: 'consentReadTerms' },
    { href: '/consent', key: 'consentReadConsent' },
];

// «Настройки» — a single modal with two views:
//   menu → an «О сервисе» section: the data-privacy controls entry + the three
//          published documents (documents open in a new tab).
//   data → the data-privacy controls (improvement opt-in, clear local history,
//          erase server data), reached from the menu, with a «← Назад» back button.
// Presentational: App owns the async (fetch settings, PATCH, clear, delete).
export default function SettingsModal({
    isOpen,
    onClose,
    improvementEnabled,
    consentSave,
    onToggleImprovement,
    isAuthenticated = false,
    onClearHistory,
    onDeleteServerHistory,
    onDeleteData,
}) {
    const { t } = useTranslation();
    const dataButton = useRef(null);
    const [view, setView] = useState('menu');
    const [confirming, setConfirming] = useState(null);

    // Never carry a pending deletion into a new session or another identity.
    const [wasOpen, setWasOpen] = useState(isOpen);
    const [wasAuthenticated, setWasAuthenticated] = useState(isAuthenticated);
    if (isOpen !== wasOpen || isAuthenticated !== wasAuthenticated) {
        if (isOpen !== wasOpen) setView('menu');
        setWasOpen(isOpen);
        setWasAuthenticated(isAuthenticated);
        setConfirming(null);
    }

    useEffect(() => {
        if (!isOpen || confirming) return undefined;
        const onKeyDown = (e) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose, confirming]);

    if (!isOpen) return null;

    const onData = view === 'data';
    const actions = [
        !isAuthenticated && {
            key: 'clear', label: t('privacyClearLabel'), hint: t('privacyClearHint'),
            button: t('privacyClearButton'), title: t('privacyClearTitle'),
            body: t('privacyClearBody'), run: onClearHistory,
        },
        {
            key: 'history', label: t('privacyServerHistoryLabel'), hint: t('privacyServerHistoryHint'),
            button: t('privacyServerHistoryButton'), title: t('privacyServerHistoryTitle'),
            body: t(isAuthenticated ? 'privacyServerHistoryBody' : 'privacyGuestHistoryBody'),
            run: onDeleteServerHistory,
        },
        {
            key: 'delete', label: t('privacyDeleteLabel'), hint: t('privacyDeleteHint'),
            button: t('privacyDeleteButton'), title: t('privacyDeleteTitle'),
            body: t(isAuthenticated ? 'privacyDeleteBody' : 'privacyGuestDeleteBody') + ' ' + t('privacyConsentRetained'),
            confirm: t('privacyDeleteConfirm'), run: onDeleteData,
        },
    ].filter(Boolean);
    const pending = actions.find(action => action.key === confirming);

    return (
        <div
            className="settings-overlay dialog-overlay"
            onMouseDown={(e) => { if (!pending && e.target === e.currentTarget) onClose(); }}
        >
            <DialogSurface className="settings-card" label={t('settingsTitle')}>
                <div className="settings-header dialog-header">
                    {onData && (
                        <button
                            type="button"
                            autoFocus
                            className="btn-icon settings-back"
                            onClick={() => {
                                setView('menu');
                                requestAnimationFrame(() => dataButton.current?.focus());
                            }}
                            title={t('settingsBack')}
                            aria-label={t('settingsBack')}
                        >
                            <ArrowLeft size={20} />
                        </button>
                    )}
                    <h2 className="settings-title">{onData ? t('privacySettingsEntry') : t('settingsTitle')}</h2>
                    <button
                        type="button"
                        className="btn-icon settings-close"
                        onClick={onClose}
                        title={t('authClose')}
                        aria-label={t('authClose')}
                    >
                        <X size={20} />
                    </button>
                </div>

                {onData ? (
                    <div key={view} className="settings-body">
                        <label className="settings-row">
                            <span className="settings-row-text">
                                <span className="settings-row-label">{t('privacyImprovementLabel')}</span>
                                <span className="settings-row-hint">{t('privacyImprovementHint')}</span>
                            </span>
                            <input
                                type="checkbox"
                                className="settings-improvement-toggle"
                                checked={!!improvementEnabled}
                                aria-busy={consentSave === 'saving' || undefined}
                                disabled={improvementEnabled == null || consentSave === 'saving'}
                                onChange={() => onToggleImprovement(!improvementEnabled)}
                            />
                        </label>

                        {consentSave === 'failed' && <p className="consent-save-error" role="alert">{t('consentSaveFailed')}</p>}
                        {consentSave === 'unavailable' && <p className="consent-save-error" role="alert">{t('consentReadFailed')}</p>}

                        {actions.map(action => (
                            <div key={action.key} className="settings-row">
                                <span className="settings-row-text">
                                    <span className="settings-row-label">{action.label}</span>
                                    <span className="settings-row-hint">{action.hint}</span>
                                </span>
                                <button type="button" className={'settings-' + action.key}
                                    aria-haspopup="dialog" onClick={e => {
                                        e.currentTarget.focus({ preventScroll: true });
                                        setConfirming(action.key);
                                    }}>
                                    {action.button}
                                </button>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div key={view} className="settings-body">
                        <button
                            type="button"
                            ref={dataButton}
                            className="settings-row-nav settings-data-row"
                            onClick={() => setView('data')}
                        >
                            <span className="settings-row-label">{t('privacySettingsEntry')}</span>
                            <ChevronRight size={18} />
                        </button>
                        <div className="settings-section-label">{t('settingsAboutSection')}</div>
                        {DOC_LINKS.map((l) => (
                            <a
                                key={l.href}
                                className="settings-row-nav settings-doc-link"
                                href={l.href}
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                <span className="settings-row-label">{t(l.key)}</span>
                                <ExternalLink size={16} />
                            </a>
                        ))}
                        {/* Stands in for a cookie banner: the service sets no cookies at all,
                            so what needs disclosing is the browser's local storage. */}
                        <p className="settings-storage-note">{t('settingsStorageNote')}</p>
                    </div>
                )}
            </DialogSurface>
            {pending && (
                <ConfirmDialog title={pending.title} action={pending.confirm ?? pending.button}
                    onDismiss={() => setConfirming(null)} onConfirm={pending.run}>
                    {pending.body}
                </ConfirmDialog>
            )}
        </div>
    );
}
