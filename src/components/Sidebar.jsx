import { useState } from 'react';
import ConfirmDialog from './ConfirmDialog.jsx';
import {
    LogIn,
    LogOut,
    MessageTyping,
    MessageSquare,
    MessageSquarePlus,
    PanelLeftClose,
    PanelLeft,
    Trash2,
    Trophy,
    Moon,
    Sun,
    Swords,
    Settings,
} from './icons.jsx';
import { useTranslation } from '../i18n.js';
import './Sidebar.css';

export default function Sidebar({
    isOpen, toggleSidebar,
    chats, activeChatId, onSelectChat, onNewChat, onDeleteChat, generatingChats,
    // Mobile-only: the top-right actions in SettingsBar move into the sidebar
    // overlay on ≤768px. Desktop never sees `.sidebar-actions` (hidden via CSS).
    currentView, setCurrentView,
    theme, toggleTheme,
    isArenaMode, setIsArenaMode,
    user, onOpenAuth, onLogout,
    onOpenSettings,
    isAuthenticated,
    // Set by App.jsx when the signed-in user's conversation list failed to load (network
    // error or non-ok response — see fetchConversations in services/api.js, which returns
    // null rather than [] for that case precisely so this can be told apart from a genuinely
    // empty history). Never true for a guest, who has no server list to fail.
    historyLoadFailed,
}) {
    const { t, lang, setLanguage } = useTranslation();
    const currentChat = currentView === 'chat' ? activeChatId : null;
    const [deletingId, setDeletingId] = useState(null);
    const deleting = deletingId == null ? null : chats.find(chat => chat.id === deletingId);

    // On mobile, every action that changes the main view (or a global setting
    // the user wants to see take effect) auto-closes the sidebar overlay so
    // they can see what they just did. On desktop the sidebar is in-flow and
    // these handlers aren't reachable (the mobile rendering is hidden via CSS).
    const closeAfter = (fn) => () => {
        fn();
        toggleSidebar();
    };

    const handleLeaderboard = closeAfter(() => {
        setCurrentView?.(currentView === 'leaderboard' ? 'chat' : 'leaderboard');
    });
    const handleArena = closeAfter(() => setIsArenaMode?.(!isArenaMode));
    // Keep the click event: toggleTheme uses it as the origin of the
    // circular theme reveal, so the new theme spreads from the tap point.
    const handleTheme = (event) => {
        toggleTheme?.(event);
        toggleSidebar();
    };
    const handleLang = closeAfter(() => setLanguage(lang === 'ru' ? 'en' : 'ru'));

    return (
        <>
            {!isOpen && (
                <button className="sidebar-toggle-btn collapsed" onClick={toggleSidebar} title={t("openSidebar")}>
                    <PanelLeft size={20} />
                </button>
            )}
            <div className="sidebar-backdrop" data-open={isOpen} onClick={toggleSidebar} aria-hidden="true" />
            <aside id="chat-sidebar" className="sidebar" aria-hidden={!isOpen} inert={!isOpen}>
                {/* Header row: brand logo on the left, collapse button on the
                    right (ChatGPT/DeepSeek-style). */}
                <div className="sidebar-header">
                    <img className="sidebar-logo" src="/menon-logo.svg" alt="Менон" />
                    <button className="sidebar-toggle-btn" onClick={toggleSidebar} title={t("closeSidebar")}>
                        <PanelLeftClose size={20} />
                    </button>
                </div>

                {/* New-chat button sits below the logo. Desktop only — on
                    mobile this affordance lives in the topbar instead (see
                    SettingsBar.new-chat-btn-icon), so the drawer doesn't
                    duplicate it. */}
                <button
                    className="new-chat-btn sidebar-new-chat-btn btn-quiet"
                    onClick={onNewChat}
                >
                    <MessageSquarePlus size={20} />
                    <span>{t("newChat")}</span>
                </button>

                <div className="sidebar-content">
                    <div className="sidebar-section-title">{t("recentChats")}</div>
                    {chats && chats.length > 0 ? (
                        <ul className="chat-list">
                            {chats.map(chat => (
                                <li
                                    key={chat.id}
                                    className={`chat-list-item ${currentChat === chat.id ? 'active' : ''}`}
                                >
                                    <button type="button" className="chat-select" title={chat.title || t("newChat")} onClick={() => onSelectChat(chat.id)}
                                        aria-current={currentChat === chat.id ? 'true' : undefined}>
                                        {generatingChats?.has(chat.id)
                                            ? <MessageTyping size={20} className="chat-icon chat-generating" />
                                            : <MessageSquare size={20} className="chat-icon" />}
                                        <span className="chat-title">{chat.title || t("newChat")}</span>
                                    </button>

                                    <button
                                        type="button"
                                        className="delete-chat-btn"
                                        aria-haspopup="dialog"
                                        onClick={(e) => {
                                            e.currentTarget.focus({ preventScroll: true });
                                            setDeletingId(chat.id);
                                        }}
                                        title={t("deleteChat")}
                                    >
                                        <Trash2 size={18} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <div className="no-chats-msg">
                            {historyLoadFailed ? t("historyLoadFailed") : t("noRecentChats")}
                        </div>
                    )}
                    {!isAuthenticated && (
                        <div className="sidebar-guest-notice">{t("guestChatsLocalOnly")}</div>
                    )}
                </div>

                {/* Mobile-only action panel — hidden via CSS on desktop. */}
                <div className="sidebar-actions" role="group">
                    {user ? (
                        <button
                            className="sidebar-action-btn"
                            onClick={closeAfter(() => onLogout?.())}
                            title={user.email}
                        >
                            <LogOut size={20} className="sidebar-action-icon" />
                            <span className="sidebar-action-label">
                                {t('signOut')} · {user.nickname || user.email}
                            </span>
                        </button>
                    ) : (
                        <button
                            className="sidebar-action-btn"
                            onClick={closeAfter(() => onOpenAuth?.())}
                            title={t('signIn')}
                        >
                            <LogIn size={20} className="sidebar-action-icon" />
                            <span className="sidebar-action-label">{t('signIn')}</span>
                        </button>
                    )}
                    <button
                        className="sidebar-action-btn"
                        onClick={handleLang}
                        title={t('langToggleAria')}
                    >
                        <span className="sidebar-action-icon language-code">{lang.toUpperCase()}</span>
                        <span className="sidebar-action-label">{lang === 'ru' ? 'Язык' : 'Language'}</span>
                    </button>
                    <button
                        className={`sidebar-action-btn ${currentView === 'leaderboard' ? 'active' : ''}`}
                        aria-current={currentView === 'leaderboard' ? 'page' : undefined}
                        onClick={handleLeaderboard}
                        title={t('arenaLeaderboardTitle')}
                    >
                        <Trophy size={20} className="sidebar-action-icon" />
                        <span className="sidebar-action-label">{t('arenaLeaderboardTitle') || 'Leaderboard'}</span>
                    </button>
                    <button
                        className={`sidebar-action-btn arena ${isArenaMode ? 'active' : ''}`}
                        onClick={handleArena}
                        title={t('tipArena')}
                        aria-pressed={isArenaMode}
                    >
                        <Swords size={20} className="sidebar-action-icon" />
                        <span className="sidebar-action-label">
                            {t('arenaLabel')}
                        </span>
                        <span className="switch-track" aria-hidden="true" />
                    </button>
                    <button
                        className="sidebar-action-btn"
                        onClick={handleTheme}
                        title={t('themeToggleAria')}
                    >
                        {theme === 'light'
                            ? <Moon size={20} className="sidebar-action-icon" />
                            : <Sun size={20} className="sidebar-action-icon" />}
                        <span className="sidebar-action-label">
                            {theme === 'light'
                                ? (lang === 'ru' ? 'Тёмная тема' : 'Dark theme')
                                : (lang === 'ru' ? 'Светлая тема' : 'Light theme')}
                        </span>
                    </button>
                </div>

                <div className="sidebar-footer">
                    <button
                        type="button"
                        className="sidebar-settings-btn"
                        onClick={onOpenSettings}
                    >
                        <Settings size={20} />
                        {t('settingsEntry')}
                    </button>
                </div>
            </aside>
            {deleting && (
                <ConfirmDialog title={t('deleteChatTitle')} action={t('privacyDeleteButton')}
                    onDismiss={() => setDeletingId(null)} onConfirm={() => onDeleteChat(deleting.id)}>
                    {t('deleteChatBefore')}<bdi>{deleting.title || t('newChat')}</bdi>{t('deleteChatAfter')}
                </ConfirmDialog>
            )}
        </>
    );
}
