import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import ChatInput from './ChatInput.jsx';

describe('Composer action', () => {
    it('keeps one button and glyph when send turns into cancel and back', () => {
        const props = { onSend: vi.fn(), onStop: vi.fn() };
        const { container, getByRole, rerender } = render(<ChatInput {...props} />);
        const button = getByRole('button');
        const glyph = button.querySelector('svg');
        const sendLabel = button.getAttribute('aria-label');
        expect(button.disabled).toBe(true);
        fireEvent.change(getByRole('textbox'), { target: { value: 'Как выбрать программу?' } });
        expect(button.disabled).toBe(false);
        fireEvent.click(button);
        expect(props.onSend).toHaveBeenCalledWith('Как выбрать программу?');
        rerender(<ChatInput {...props} generating disabled />);
        expect(container.querySelector('.send-btn.stop')).toBe(button);
        expect(button.querySelector('svg')).toBe(glyph);
        expect(button.getAttribute('aria-label')).not.toBe(sendLabel);
        expect(button.type).toBe('button');
        fireEvent.click(button);
        expect(props.onStop).toHaveBeenCalledTimes(1);
        expect(props.onSend).toHaveBeenCalledTimes(1);
        rerender(<ChatInput {...props} />);
        expect(getByRole('button').querySelector('svg')).toBe(glyph);
        expect(button.getAttribute('aria-label')).toBe(sendLabel);
        expect(button.disabled).toBe(true);
    });
});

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
