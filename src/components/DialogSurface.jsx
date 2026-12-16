import { useLayoutEffect, useRef } from 'react';
import './DialogSurface.css';

// Each modal keeps its own dismissal rules, including required consent.
export default function DialogSurface({ className, label, children }) {
    const surface = useRef(null);
    useLayoutEffect(() => {
        const previous = document.activeElement;
        const dialog = surface.current;
        dialog.focus({ preventScroll: true });
        return () => previous?.focus?.({ preventScroll: true });
    }, []);

    function cycleFocus(e) {
        if (e.key !== 'Tab') return;
        const items = [...surface.current.querySelectorAll(
            'button:enabled, input:enabled, textarea:enabled, select:enabled, a[href]'
        )].filter(el => el.tabIndex >= 0 && el.getClientRects().length);
        const first = items[0];
        const last = items.at(-1);
        if (e.target === surface.current || e.target === (e.shiftKey ? first : last) || !first) {
            e.preventDefault();
            (e.shiftKey ? last : first)?.focus();
        }
    }

    return (
        <div className={'dialog-surface ' + className} ref={surface} role="dialog"
            aria-label={label} aria-modal="true" tabIndex={-1} onKeyDown={cycleFocus}>
            {children}
        </div>
    );
}
