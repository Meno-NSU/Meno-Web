import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import DialogSurface from './DialogSurface.jsx';

describe('DialogSurface', () => {
    it('brings focus into the modal and restores the trigger on exit', () => {
        const button = document.createElement('button');
        document.body.append(button);
        button.focus();
        const { unmount } = render(<DialogSurface label="Настройки" className="settings-card">
            <button>Назад</button><button>Закрыть</button>
        </DialogSurface>);
        const dialog = screen.getByRole('dialog', { name: 'Настройки' });
        expect(document.activeElement).toBe(dialog);
        const [first, last] = dialog.querySelectorAll('button');
        // jsdom has no layout. Represent both controls as visible.
        first.getClientRects = last.getClientRects = () => [{ width: 38, height: 38 }];
        fireEvent.keyDown(dialog, { key: 'Tab' });
        expect(document.activeElement).toBe(first);
        fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
        expect(document.activeElement).toBe(last);
        fireEvent.keyDown(last, { key: 'Tab' });
        expect(document.activeElement).toBe(first);
        unmount();
        expect(document.activeElement).toBe(button);
        button.remove();
    });
});
