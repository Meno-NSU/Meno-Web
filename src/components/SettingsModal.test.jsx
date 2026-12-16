import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';

import SettingsModal from './SettingsModal.jsx';

function renderModal(props = {}) {
    return render(
        <SettingsModal
            isOpen
            onClose={vi.fn()}
            improvementEnabled={false}
            onToggleImprovement={vi.fn()}
            onClearHistory={vi.fn()}
            onDeleteServerHistory={vi.fn()}
            onDeleteData={vi.fn()}
            {...props}
        />,
    );
}

// Navigate from the «О сервисе» menu into the data-controls sub-view.
function openData(container) {
    fireEvent.click(container.querySelector('.settings-data-row'));
}

describe('SettingsModal', () => {
    it('renders nothing when closed', () => {
        const { container } = renderModal({ isOpen: false });
        expect(container.firstChild).toBeNull();
    });

    it('is a modal dialog', () => {
        const { container } = renderModal();
        expect(container.querySelector('[role="dialog"]').getAttribute('aria-modal')).toBe('true');
    });

    describe('menu view («О сервисе»)', () => {
        it('shows the «О сервисе» section with the data-controls entry and three document links', () => {
            const { container } = renderModal();
            expect(container.querySelector('.settings-section-label')).not.toBeNull();
            expect(container.querySelector('.settings-data-row')).not.toBeNull();
            const hrefs = [...container.querySelectorAll('.settings-doc-link')].map((a) => a.getAttribute('href'));
            expect(hrefs).toEqual(expect.arrayContaining(['/privacy', '/terms', '/consent']));
        });

        it('opens the documents in a new tab', () => {
            const { container } = renderModal();
            for (const a of container.querySelectorAll('.settings-doc-link')) {
                expect(a.getAttribute('target')).toBe('_blank');
            }
        });

        it('has no back control on the menu view', () => {
            const { container } = renderModal();
            expect(container.querySelector('.settings-back')).toBeNull();
        });
    });

    describe('data sub-view («Данные и конфиденциальность»)', () => {
        it('opens when the data-controls entry is clicked', () => {
            const { container } = renderModal();
            expect(container.querySelector('.settings-improvement-toggle')).toBeNull();
            openData(container);
            expect(container.querySelector('.settings-improvement-toggle')).not.toBeNull();
        });

        it('reflects the current improvement state on the toggle', () => {
            const { container } = renderModal({ improvementEnabled: true });
            openData(container);
            expect(container.querySelector('.settings-improvement-toggle').checked).toBe(true);
        });

        it('toggles improvement to the negated value', () => {
            const onToggleImprovement = vi.fn();
            const { container } = renderModal({ improvementEnabled: false, onToggleImprovement });
            openData(container);
            fireEvent.click(container.querySelector('.settings-improvement-toggle'));
            expect(onToggleImprovement).toHaveBeenCalledWith(true);
        });

        it.each([
            ['clear', 'Очистить историю в браузере?'],
            ['history', 'Удалить историю на сервере?'],
            ['delete', 'Удалить мои данные?'],
        ])('opens a separate confirmation for %s and returns to settings on cancel', (name, title) => {
            const action = vi.fn();
            const onClose = vi.fn();
            const { container, getByRole } = renderModal({
                onClose, onClearHistory: action, onDeleteData: action, onDeleteServerHistory: action,
            });
            openData(container);
            fireEvent.click(container.querySelector('.settings-' + name));
            const dialog = getByRole('dialog', { name: title });
            expect(document.activeElement).toBe(dialog.querySelector('.confirm-cancel'));
            fireEvent.keyDown(document, { key: 'Escape' });
            fireEvent(dialog, new Event('cancel', { cancelable: true }));
            expect(onClose).not.toHaveBeenCalled();
            expect(action).not.toHaveBeenCalled();
            expect(container.querySelector('dialog')).toBeNull();
            expect(container.querySelector('.settings-' + name)).not.toBeNull();
        });

        it('prevents duplicate requests, displays failures and allows a retry', async () => {
            let finish;
            const request = new Promise(resolve => { finish = resolve; });
            const remove = vi.fn().mockReturnValueOnce(request).mockResolvedValueOnce(true);
            const { container, findByRole } = renderModal({ onDeleteData: remove });
            openData(container);
            fireEvent.click(container.querySelector('.settings-delete'));
            const erase = container.querySelector('.confirm-delete');
            fireEvent.click(erase);
            fireEvent.click(erase);
            expect(erase.disabled).toBe(true);
            expect(remove).toHaveBeenCalledTimes(1);
            await act(async () => finish(false));
            expect(await findByRole('alert')).toBeTruthy();
            expect(erase.disabled).toBe(false);
            await act(async () => fireEvent.click(erase));
            expect(remove).toHaveBeenCalledTimes(2);
            expect(container.querySelector('dialog')).toBeNull();
        });

        it('discards a pending confirmation if the user signs in', () => {
            const onClearHistory = vi.fn();
            const { container, rerender } = renderModal({ onClearHistory });
            openData(container);
            fireEvent.click(container.querySelector('.settings-clear'));
            rerender(<SettingsModal isOpen isAuthenticated onClearHistory={onClearHistory} />);
            expect(container.querySelector('dialog')).toBeNull();
            expect(container.querySelector('.settings-clear')).toBeNull();
            expect(onClearHistory).not.toHaveBeenCalled();
        });

        it('clears local history only after a modal confirmation', () => {
            const onClearHistory = vi.fn();
            const { container } = renderModal({ onClearHistory });
            openData(container);
            fireEvent.click(container.querySelector('.settings-clear'));
            expect(onClearHistory).not.toHaveBeenCalled();
            fireEvent.click(container.querySelector('.confirm-dialog .confirm-delete'));
            expect(onClearHistory).toHaveBeenCalled();
        });

        // Signed in, `chats` (what this button clears) is the guest's hidden
        // pre-sign-in history, not what the sidebar renders (serverChats) — the
        // control would silently destroy it while looking like a no-op. Offering
        // it only as a guest keeps the control's visible effect honest.
        it('hides the local-history control while signed in', () => {
            const { container } = renderModal({ isAuthenticated: true });
            openData(container);
            expect(container.querySelector('.settings-clear')).toBeNull();
            expect(container.querySelector('.confirm-dialog .confirm-delete')).toBeNull();
        });

        it('shows the local-history control for a guest (the default)', () => {
            const { container } = renderModal();
            openData(container);
            expect(container.querySelector('.settings-clear')).not.toBeNull();
        });

        // Three distinct destructive actions, and each must stay distinct: clearing this
        // browser, erasing the server history but keeping the account, and full erasure.
        it('deletes the server history only after a modal confirmation, without touching the others', () => {
            const onDeleteServerHistory = vi.fn();
            const onClearHistory = vi.fn();
            const onDeleteData = vi.fn();
            const { container } = renderModal({ onDeleteServerHistory, onClearHistory, onDeleteData });
            openData(container);
            fireEvent.click(container.querySelector('.settings-history'));
            expect(onDeleteServerHistory).not.toHaveBeenCalled();
            fireEvent.click(container.querySelector('.confirm-dialog .confirm-delete'));
            expect(onDeleteServerHistory).toHaveBeenCalled();
            expect(onClearHistory).not.toHaveBeenCalled();
            expect(onDeleteData).not.toHaveBeenCalled();
        });

        it('cancels the server-history confirm without deleting', () => {
            const onDeleteServerHistory = vi.fn();
            const { container } = renderModal({ onDeleteServerHistory });
            openData(container);
            fireEvent.click(container.querySelector('.settings-history'));
            fireEvent.click(container.querySelector('.confirm-dialog .confirm-cancel'));
            expect(onDeleteServerHistory).not.toHaveBeenCalled();
            expect(container.querySelector('.settings-history')).not.toBeNull();
        });

        it('deletes all data only after a modal confirmation', () => {
            const onDeleteData = vi.fn();
            const { container } = renderModal({ onDeleteData });
            openData(container);
            fireEvent.click(container.querySelector('.settings-delete'));
            expect(onDeleteData).not.toHaveBeenCalled();
            fireEvent.click(container.querySelector('.confirm-dialog .confirm-delete'));
            expect(onDeleteData).toHaveBeenCalled();
        });

        it('returns to the menu via the back control', () => {
            const { container } = renderModal();
            openData(container);
            expect(container.querySelector('.settings-section-label')).toBeNull();
            fireEvent.click(container.querySelector('.settings-back'));
            expect(container.querySelector('.settings-section-label')).not.toBeNull();
        });
    });

    describe('closing', () => {
        it('closes via the X button', () => {
            const onClose = vi.fn();
            const { container } = renderModal({ onClose });
            fireEvent.click(container.querySelector('.settings-close'));
            expect(onClose).toHaveBeenCalled();
        });

        it('closes on Escape', () => {
            const onClose = vi.fn();
            renderModal({ onClose });
            fireEvent.keyDown(document, { key: 'Escape' });
            expect(onClose).toHaveBeenCalled();
        });

        it('closes on backdrop click', () => {
            const onClose = vi.fn();
            const { container } = renderModal({ onClose });
            fireEvent.mouseDown(container.querySelector('.settings-overlay'));
            expect(onClose).toHaveBeenCalled();
        });

        it('reopens on the menu view even if closed from the data sub-view', () => {
            const onClose = vi.fn();
            const { container, rerender } = renderModal({ onClose });
            openData(container);
            rerender(
                <SettingsModal
                    isOpen={false}
                    onClose={onClose}
                    improvementEnabled={false}
                    onToggleImprovement={vi.fn()}
                    onClearHistory={vi.fn()}
                    onDeleteData={vi.fn()}
                />,
            );
            rerender(
                <SettingsModal
                    isOpen
                    onClose={onClose}
                    improvementEnabled={false}
                    onToggleImprovement={vi.fn()}
                    onClearHistory={vi.fn()}
                    onDeleteData={vi.fn()}
                />,
            );
            expect(container.querySelector('.settings-section-label')).not.toBeNull();
        });
    });
});
