import { useEffect } from 'react';
import { X } from './icons.jsx';
import ArenaMark from './ArenaMark.jsx';
import { useTranslation } from '../i18n.js';
import DialogSurface from './DialogSurface.jsx';
import './ArenaIntroModal.css';

// One-time explainer shown the first time the user enables Arena mode (see
// services/arenaIntro.js for the seen-flag). Purely informational: every exit
// (Ok, X, Esc, backdrop) just closes it — the mode itself is already on.
export default function ArenaIntroModal({ onClose }) {
    const { t } = useTranslation();

    useEffect(() => {
        const onKeyDown = (e) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    return (
        <div
            className="arena-intro-overlay dialog-overlay"
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <DialogSurface className="arena-intro-card" label={t('arenaIntroTitle')}>
                <button
                    type="button"
                    className="btn-icon arena-intro-close dialog-close"
                    onClick={onClose}
                    aria-label={t('authClose')}
                >
                    <X size={20} />
                </button>
                <div className="arena-intro-icon" aria-hidden="true">
                    <ArenaMark />
                </div>
                <h2 className="arena-intro-title">{t('arenaIntroTitle')}</h2>
                <p className="arena-intro-body">{t('arenaIntroBody')}</p>
                <button
                    type="button"
                    className="arena-intro-ok dialog-action"
                    onClick={onClose}
                >
                    {t('arenaIntroOk')}
                </button>
            </DialogSurface>
        </div>
    );
}
