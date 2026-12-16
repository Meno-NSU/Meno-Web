import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import ChatInput from './ChatInput.jsx';

describe('ChatInput footer', () => {
    it('does not show the "by sending you accept" consent notice (it lives in the documents now)', () => {
        const { container } = render(<ChatInput onSend={vi.fn()} onStop={vi.fn()} />);
        expect(container.querySelector('.input-consent-notice')).toBeNull();
    });

    it('still shows the model disclaimer', () => {
        const { container } = render(<ChatInput onSend={vi.fn()} onStop={vi.fn()} />);
        expect(container.querySelector('.input-disclaimer')).not.toBeNull();
    });

    it('does not show the history notice (the consent gate covers storage and the documents)', () => {
        const { container } = render(<ChatInput onSend={vi.fn()} onStop={vi.fn()} />);
        expect(container.querySelector('.input-history-notice')).toBeNull();
    });
});

describe('ChatInput focus', () => {
    it('waits for the user to focus the field on mobile', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        try {
            const { getByRole } = render(<ChatInput />);
            const textarea = getByRole('textbox');
            expect(document.activeElement).not.toBe(textarea);
            textarea.focus();
            expect(document.activeElement).toBe(textarea);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('preserves another control’s focus while the model list loads', () => {
        const form = (modelsAvailable) => (
            <>
                <button type="button">Settings</button>
                <ChatInput modelsAvailable={modelsAvailable} />
            </>
        );
        const { getByRole, rerender } = render(form(false));
        const settings = getByRole('button', { name: 'Settings' });
        settings.focus();
        rerender(form(true));
        expect(document.activeElement).toBe(settings);
    });
});
