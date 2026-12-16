import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '../i18n.js';
import './DialogSurface.css';

// A native modal keeps the rest of the app inert, including the mobile
// drawer and the settings panel behind a privacy confirmation.
export default function ConfirmDialog({ title, children, action, onConfirm, onDismiss }) {
    const { t } = useTranslation();
    const dialog = useRef(null);
    const titleId = useId();
    const descriptionId = useId();
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);

    useLayoutEffect(() => {
        const node = dialog.current;
        node.showModal();
        return () => node.close();
    }, []);

    const confirm = async () => {
        if (busy) return;
        setFailed(false);
        setBusy(true);
        try {
            const result = onConfirm();
            if ((result?.then ? await result : result) !== false) {
                onDismiss();
                return;
            }
        } catch {
            // Keep the question open so the user can retry or cancel.
        }
        setFailed(true);
        setBusy(false);
    };

    return (
        <dialog ref={dialog} className="confirm-dialog" aria-labelledby={titleId}
            aria-describedby={descriptionId}
            onCancel={e => {
                e.preventDefault();
                if (!busy) onDismiss();
            }}
            onClick={e => {
                if (e.target === e.currentTarget && !busy) onDismiss();
            }}>
            <div className="dialog-surface confirm-card">
                <h2 id={titleId}>{title}</h2>
                <p id={descriptionId}>{children}</p>
                {failed && <p role="alert">{t('deleteFailed')}</p>}
                <div className="confirm-actions">
                    <button type="button" className="confirm-cancel" disabled={busy} onClick={onDismiss}>
                        {t('privacyCancel')}
                    </button>
                    <button type="button" className="confirm-delete" disabled={busy} onClick={confirm}>
                        {busy ? t('deleting') : action}
                    </button>
                </div>
            </div>
        </dialog>
    );
}
