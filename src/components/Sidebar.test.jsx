import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Sidebar from './Sidebar.jsx';

const baseProps = {
    isOpen: true,
    toggleSidebar: vi.fn(),
    chats: [],
    activeChatId: null,
    onSelectChat: vi.fn(),
    onNewChat: vi.fn(),
    onDeleteChat: vi.fn(),
    generatingChats: new Set(),
    currentView: 'chat',
    setCurrentView: vi.fn(),
    theme: 'light',
    toggleTheme: vi.fn(),
    isArenaMode: false,
    setIsArenaMode: vi.fn(),
    user: null,
    onOpenAuth: vi.fn(),
    onLogout: vi.fn(),
    onOpenSettings: vi.fn(),
};

describe('Sidebar guest notice', () => {
    it('distinguishes browser access from server storage of chats and source marks', () => {
        render(<Sidebar {...baseProps} isAuthenticated={false} />);
        expect(screen.getByText(/видны только в этом браузере.*чатов и отметок хранятся на сервере/i)).toBeTruthy();
    });

    it('does not show that notice to a signed-in user', () => {
        render(<Sidebar {...baseProps} isAuthenticated />);
        expect(screen.queryByText(/только в этом браузере/i)).toBeNull();
    });
});

describe('Sidebar history load failure', () => {
    it('shows a could-not-load message instead of the empty state when told the load failed', () => {
        render(<Sidebar {...baseProps} isAuthenticated historyLoadFailed />);
        expect(screen.getByText(/не удалось загрузить историю/i)).toBeTruthy();
        expect(screen.queryByText('Нет недавних чатов')).toBeNull();
    });

    it('still shows the ordinary empty state when the load did not fail', () => {
        render(<Sidebar {...baseProps} isAuthenticated historyLoadFailed={false} />);
        expect(screen.getByText('Нет недавних чатов')).toBeTruthy();
        expect(screen.queryByText(/не удалось загрузить историю/i)).toBeNull();
    });

    it('does not show the failure message once there are chats to list', () => {
        render(<Sidebar
            {...baseProps}
            isAuthenticated
            historyLoadFailed
            chats={[{ id: 'c1', title: 'Чат 1' }]}
        />);
        expect(screen.getByText('Чат 1')).toBeTruthy();
        expect(screen.queryByText(/не удалось загрузить историю/i)).toBeNull();
    });
});

describe('Current view and active generation', () => {
    const withChat = { ...baseProps, activeChatId: 'one', chats: [{ id: 'one', title: 'Программы' }] };

    it('keeps the right chat selected for deletion and cancels safely on backdrop click', () => {
        const chats = [...withChat.chats, { id: 'two', title: 'Общежитие' }];
        const onDeleteChat = vi.fn();
        const props = { ...withChat, chats, onDeleteChat };
        const { container, rerender } = render(<Sidebar {...props} />);
        const button = container.querySelectorAll('.delete-chat-btn')[1];
        fireEvent.click(button);
        const dialog = screen.getByRole('dialog', { name: 'Удалить чат?' });
        expect(dialog.textContent).toContain('Общежитие');
        expect(document.activeElement).toBe(dialog.querySelector('.confirm-cancel'));
        fireEvent.click(dialog);
        expect(onDeleteChat).not.toHaveBeenCalled();
        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.click(button);
        rerender(<Sidebar {...props} chats={[...chats].reverse()} />);
        fireEvent.click(container.querySelector('.confirm-delete'));
        expect(onDeleteChat).toHaveBeenCalledTimes(1);
        expect(onDeleteChat).toHaveBeenCalledWith('two');
    });

    it('highlights only the current destination, including when returning from the leaderboard', () => {
        const { container, rerender } = render(<Sidebar {...withChat} />);
        const current = () => [...container.querySelectorAll('[aria-current]')];
        const chat = container.querySelector('.chat-select');
        expect(current()).toEqual([chat]);
        rerender(<Sidebar {...withChat} currentView="leaderboard" />);
        expect(current()).toEqual([container.querySelector('.sidebar-action-btn.active')]);
        expect(container.querySelector('.chat-list-item.active')).toBeNull();
        rerender(<Sidebar {...withChat} />);
        expect(current()).toEqual([chat]);
    });

    it('confines generation feedback to the icon and keeps the title stable', () => {
        const { container, rerender } = render(<Sidebar {...withChat} generatingChats={new Set(['one'])} />);
        const title = container.querySelector('.chat-title');
        expect(container.querySelector('.chat-icon.chat-generating')).not.toBeNull();
        rerender(<Sidebar {...withChat} />);
        expect(container.querySelector('.chat-generating')).toBeNull();
        expect(container.querySelector('.chat-title')).toBe(title);
    });
});
