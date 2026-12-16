import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import SettingsBar from './SettingsBar.jsx';

function renderBar({
    currentView = 'chat',
    setCurrentView = vi.fn(),
    user = null,
    onOpenAuth = vi.fn(),
    onLogout = vi.fn(),
    models = [],
    onModelChange = vi.fn(),
    isArenaMode = false,
    setIsArenaMode = vi.fn(),
} = {}) {
    return render(
        <SettingsBar
            theme="light"
            toggleTheme={() => {}}
            isSidebarOpen={true}
            models={models}
            selectedModel=""
            onModelChange={onModelChange}
            onDropdownOpen={() => {}}
            isArenaMode={isArenaMode}
            setIsArenaMode={setIsArenaMode}
            currentView={currentView}
            setCurrentView={setCurrentView}
            onOpenSidebar={() => {}}
            user={user}
            onOpenAuth={onOpenAuth}
            onLogout={onLogout}
        />,
    );
}

describe('SettingsBar leaderboard toggle', () => {
    it('opens the leaderboard from chat view', () => {
        const setCurrentView = vi.fn();
        renderBar({ currentView: 'chat', setCurrentView });
        const btn = screen.getByRole('button', { name: /leaderboard|таблиц/i });
        fireEvent.click(btn);
        expect(setCurrentView).toHaveBeenCalledWith('leaderboard');
    });

    it('closes the leaderboard when already open', () => {
        const setCurrentView = vi.fn();
        renderBar({ currentView: 'leaderboard', setCurrentView });
        const btn = screen.getByRole('button', { name: /leaderboard|таблиц/i });
        fireEvent.click(btn);
        expect(setCurrentView).toHaveBeenCalledWith('chat');
    });

    it('marks the trophy button active when leaderboard is open', () => {
        renderBar({ currentView: 'leaderboard' });
        const btn = screen.getByRole('button', { name: /leaderboard|таблиц/i });
        expect(btn.className).toMatch(/\bactive\b/);
    });
});

describe('SettingsBar explanatory tooltips', () => {
    it('attaches localized hint bubbles to the header controls', () => {
        const { container } = renderBar();
        const texts = [...container.querySelectorAll('.tooltip-bubble')].map((el) => el.textContent);
        expect(texts.some((s) => /две модели|two models/i.test(s))).toBe(true); // arena
        expect(texts.some((s) => /рейтинг|ratings/i.test(s))).toBe(true); // leaderboard
        expect(texts.some((s) => /язык|language/i.test(s))).toBe(true); // language
        expect(texts.some((s) => /тему|theme/i.test(s))).toBe(true); // theme
    });

    it('keeps the hardcoded English titles out (hints are localizable now)', () => {
        renderBar();
        expect(screen.queryByTitle(/Arena Mode is|Switch language|Switch to (dark|light) mode/)).toBeNull();
    });
});

describe('SettingsBar auth controls', () => {
    it('shows the sign-in button for anonymous users and opens the auth modal', () => {
        const onOpenAuth = vi.fn();
        renderBar({ user: null, onOpenAuth });
        const btn = screen.getByRole('button', { name: /sign in|войти/i });
        fireEvent.click(btn);
        expect(onOpenAuth).toHaveBeenCalled();
    });

    it('shows the account chip with the nickname when signed in', () => {
        renderBar({ user: { id: 1, email: 'demo@nsu.ru', nickname: 'Demo' } });
        expect(screen.queryByRole('button', { name: /sign in|войти/i })).toBeNull();
        expect(screen.getByText('Demo')).toBeTruthy();
    });

    it('falls back to the email when the user has no nickname', () => {
        renderBar({ user: { id: 1, email: 'demo@nsu.ru', nickname: null } });
        expect(screen.getByText('demo@nsu.ru')).toBeTruthy();
    });

    it('logs out from the account menu', () => {
        const onLogout = vi.fn();
        renderBar({ user: { id: 1, email: 'demo@nsu.ru', nickname: 'Demo' }, onLogout });
        fireEvent.click(screen.getByText('Demo'));
        fireEvent.click(screen.getByText(/sign out|выйти/i));
        expect(onLogout).toHaveBeenCalled();
    });
});

describe('SettingsBar locked models', () => {
    const models = [
        { id: 'local-vllm', stand_id: 'ragu', provider: 'vllm', display_name: 'Local vLLM' },
        { id: 'openrouter/demo', stand_id: 'ragu', provider: 'openrouter', featured: true, display_name: 'OR Demo', requires_auth: true },
    ];

    function openDropdown(container) {
        fireEvent.click(container.querySelector('.model-dropdown-trigger'));
    }

    it('opens the auth modal instead of selecting a locked model', () => {
        const onOpenAuth = vi.fn();
        const onModelChange = vi.fn();
        const { container } = renderBar({ models, onOpenAuth, onModelChange });
        openDropdown(container);
        fireEvent.click(screen.getByText('OR Demo'));
        expect(onOpenAuth).toHaveBeenCalled();
        expect(onModelChange).not.toHaveBeenCalled();
    });

    it('still selects unlocked models normally', () => {
        const onOpenAuth = vi.fn();
        const onModelChange = vi.fn();
        const { container } = renderBar({ models, onOpenAuth, onModelChange });
        openDropdown(container);
        fireEvent.click(screen.getByText('Local vLLM'));
        expect(onModelChange).toHaveBeenCalledWith('local-vllm');
        expect(onOpenAuth).not.toHaveBeenCalled();
    });

    it('marks the locked item with a sign-in hint', () => {
        const { container } = renderBar({ models });
        openDropdown(container);
        const locked = screen.getByText('OR Demo').closest('button');
        expect(locked.textContent).toMatch(/Войти/);
        expect(locked.title).toMatch(/sign in|войдите/i);
    });
});

describe('Arena header', () => {
    it('keeps the model picker out of random pairs and offers a mobile exit', () => {
        const setIsArenaMode = vi.fn();
        const { container } = renderBar({ isArenaMode: true, setIsArenaMode });
        expect(container.querySelector('.model-dropdown-trigger')).toBeNull();
        expect(container.querySelector('.arena-context').textContent).toMatch(/сравнение ответов|compare answers/i);
        expect(container.querySelectorAll('.arena-mark[aria-hidden=true] img[src="/menon-icon.svg"]')).toHaveLength(2);
        expect(container.querySelectorAll('.arena-mark .arena-blade')).toHaveLength(2);
        expect(container.querySelector('.arena-mark .arena-spark')).not.toBeNull();
        fireEvent.click(container.querySelector('.mobile-arena-toggle'));
        expect(setIsArenaMode).toHaveBeenCalledWith(false);
    });
});
