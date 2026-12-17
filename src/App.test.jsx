import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import App from './App.jsx';
import { saveChats } from './store/chatStore.js';

// The whole surface App (transitively) imports from services/api.js, so every
// named export any file in the render tree destructures must exist here —
// App.jsx itself, plus authStore.js (fetchMe/getAuthToken/login/register/
// setAuthToken/updateNickname), ChatArea.jsx (submitArenaVote),
// MessageFeedback.jsx (submitFeedback/clearFeedback) and Leaderboard.jsx
// (fetchContributorLeaderboard) — the last is only ever imported, never
// rendered (currentView starts 'chat'), but the import itself must resolve.
vi.mock('./services/api.js', () => ({
  clearChatHistory: vi.fn(),
  ensureGuestSession: vi.fn(),
  fetchConversation: vi.fn(),
  fetchConversations: vi.fn(),
  fetchKnowledgeBases: vi.fn(),
  fetchModels: vi.fn(),
  refreshModels: vi.fn(),
  sendChatMessage: vi.fn(),
  recordArenaTurn: vi.fn(),
  fetchServiceStatus: vi.fn(),
  getPrivacySettings: vi.fn(),
  patchPrivacySettings: vi.fn(),
  getLegalDocuments: vi.fn(),
  deleteMyData: vi.fn(),
  deleteServerHistory: vi.fn(),
  setGuestToken: vi.fn(),
  submitSurvey: vi.fn(),
  clearFeedback: vi.fn(),
  submitFeedback: vi.fn(),
  submitArenaVote: vi.fn(),
  fetchContributorLeaderboard: vi.fn(),
  fetchMe: vi.fn(),
  getAuthToken: vi.fn(),
  getGuestToken: vi.fn(() => 'guest-token'),
  login: vi.fn(),
  register: vi.fn(),
  setAuthToken: vi.fn(),
  updateNickname: vi.fn(),
}));

// Real shouldShowSurvey draws from Math.random() (SURVEY_PROBABILITY = 0.1) — mocked so the
// end-of-session survey modal's appearance is deterministic wherever a test cares about it,
// and so no other test can flake the ~10% of the time a chat it leaves happens to qualify.
vi.mock('./services/surveyGate.js', () => ({
  shouldShowSurvey: vi.fn(),
}));

// The real rating sync, with forgetFeedback watched: whatever is queued for a chat must not be sent after the
// person signs out or the chat is deleted.
vi.mock('./services/feedbackSync.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, forgetFeedback: vi.fn(actual.forgetFeedback) };
});
import { forgetFeedback } from './services/feedbackSync.js';

import {
  fetchModels,
  refreshModels,
  fetchKnowledgeBases,
  fetchConversations,
  fetchConversation,
  ensureGuestSession,
  getPrivacySettings,
  getLegalDocuments,
  getAuthToken,
  fetchMe,
  login,
  register,
  patchPrivacySettings,
  submitSurvey,
  sendChatMessage,
  clearChatHistory,
} from './services/api.js';
import { shouldShowSurvey } from './services/surveyGate.js';

const MODEL = { id: 'm1', display_name: 'Model 1', stand_id: 'ragu', provider: 'vllm' };
const KB = { id: 'kb1', name: 'KB 1', available: true };

// Re-established before every test (not just `.mockClear()`, which would leave
// a previous test's `.mockImplementation`/`.mockResolvedValue` in place) so
// each test starts from the same known-good baseline regardless of run order.
function resetApiMocks() {
  ensureGuestSession.mockResolvedValue('guest-token');
  fetchModels.mockResolvedValue({ models: [MODEL], coreModelId: 'm1' });
  refreshModels.mockResolvedValue({ models: [MODEL], coreModelId: 'm1' });
  fetchKnowledgeBases.mockResolvedValue([KB]);
  fetchConversations.mockResolvedValue([]);
  fetchConversation.mockResolvedValue(null);
  // menoImprovement: true keeps the (unrelated) consent modal from popping up
  // and obscuring the assertions below.
  getPrivacySettings.mockResolvedValue({ serviceAndHistory: true, menoImprovement: true });
  getLegalDocuments.mockResolvedValue([]);
  getAuthToken.mockReturnValue(null);
  fetchMe.mockResolvedValue(null);
  login.mockResolvedValue({});
  submitSurvey.mockResolvedValue({});
  clearChatHistory.mockResolvedValue({});
  // Default false: a test that doesn't care about the survey must never have it pop up and
  // obscure its own assertions (see the comment on the vi.mock above).
  shouldShowSurvey.mockReturnValue(false);
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  resetApiMocks();
});

it('tracks the visible chat viewport as the keyboard resizes and pans it', async () => {
  const viewport = Object.assign(new EventTarget(), { height: 760, offsetTop: 0, scale: 1 });
  vi.stubGlobal('visualViewport', viewport);
  try {
    const { container } = render(<App />);
    const app = container.querySelector('.app-container');
    expect(app.style.getPropertyValue('--chat-viewport-height')).toBe('760px');

    viewport.height = 395;
    viewport.dispatchEvent(new Event('resize'));
    await waitFor(() => expect(app.style.getPropertyValue('--chat-viewport-height')).toBe('395px'));

    viewport.offsetTop = 58;
    viewport.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(app.style.getPropertyValue('--chat-viewport-top')).toBe('58px'));

    viewport.scale = 2;
    viewport.dispatchEvent(new Event('resize'));
    await waitFor(() => expect(app.hasAttribute('data-visual-viewport')).toBe(false));

    Object.assign(viewport, { height: 760, offsetTop: 0, scale: 1 });
    viewport.dispatchEvent(new Event('resize'));
    await waitFor(() => {
      expect(app.style.getPropertyValue('--chat-viewport-height')).toBe('760px');
      expect(app.style.getPropertyValue('--chat-viewport-top')).toBe('0px');
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

function seedGuestChat() {
  saveChats([{
    id: 'guest-1',
    title: 'Локальный чат',
    messages: [{ role: 'user', content: 'Привет' }],
    updatedAt: Date.now(),
    runtimeConfig: { modelId: '', knowledgeBaseId: '', sessionId: 'guest-1' },
  }]);
}

describe('App — a signed-in identity replaces the visible chats, and signing out restores them', () => {
  it('shows the guest chat; signing in swaps in the server chats and hides the guest one; signing out brings it back', async () => {
    seedGuestChat();
    fetchConversations.mockResolvedValue([
      { id: 'srv-1', preview: 'Чат с сервера 1', updated_at: '2026-07-20T00:00:00Z' },
      { id: 'srv-2', preview: 'Чат с сервера 2', updated_at: '2026-07-19T00:00:00Z' },
    ]);
    fetchConversation.mockResolvedValue({ turns: [] });
    login.mockResolvedValue({
      token: 'tok-1',
      user: { id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' },
    });

    const { container } = render(<App />);

    // Guest: sees their own local chat.
    await waitFor(() => expect(screen.getByText('Локальный чат')).toBeTruthy());

    // Sign in through the real UI: SettingsBar's sign-in affordance opens
    // AuthModal; fill and submit the login form (defaults to the login tab).
    fireEvent.click(container.querySelector('.auth-signin-btn'));
    fireEvent.change(container.querySelector('.auth-card input[type="email"]'), {
      target: { value: 'demo@nsu.ru' },
    });
    fireEvent.change(container.querySelector('.auth-card input[type="password"]'), {
      target: { value: 'secret123' },
    });
    fireEvent.submit(container.querySelector('.auth-form'));

    // Signed in: the server's conversations replace the sidebar; the guest
    // chat is gone — hidden by chatsForIdentity, per the design.
    await waitFor(() => expect(screen.getByText('Чат с сервера 1')).toBeTruthy());
    expect(screen.getByText('Чат с сервера 2')).toBeTruthy();
    expect(screen.queryByText('Локальный чат')).toBeNull();

    // Sign out via SettingsBar's account menu.
    expect(forgetFeedback).not.toHaveBeenCalled();
    fireEvent.click(container.querySelector('.auth-chip'));
    fireEvent.click(container.querySelector('.auth-menu-item'));
    expect(forgetFeedback).toHaveBeenCalledWith(); // nothing queued goes out under the next identity

    // Signed out: the guest's local chat is back — proving it was hidden,
    // not destroyed, and the server chats are gone from view again.
    await waitFor(() => expect(screen.getByText('Локальный чат')).toBeTruthy());
    expect(screen.queryByText('Чат с сервера 1')).toBeNull();
    expect(screen.queryByText('Чат с сервера 2')).toBeNull();
  });
});

describe('App — deleting a chat', () => {
  it('forgets the ratings still being saved for that chat, then deletes it on the server', async () => {
    seedGuestChat();
    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByText('Локальный чат')).toBeTruthy());

    fireEvent.click(container.querySelector('.delete-chat-btn'));
    expect(forgetFeedback).not.toHaveBeenCalledWith('guest-1');
    expect(clearChatHistory).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Удалить чат?' }).textContent).toContain('Локальный чат');
    fireEvent.click(container.querySelector('.confirm-delete'));
    expect(forgetFeedback).toHaveBeenCalledWith('guest-1');
    await waitFor(() => expect(clearChatHistory).toHaveBeenCalledWith('guest-1'));
  });
});

describe('App — a signed-in user with no stored history can still send', () => {
  it('has a chat to send into after signing in with an empty history', async () => {
    // Returning signed-in user (stored token verified on mount), no conversations
    // on the server. Before the fix serverChats stayed [], so activeChatId was
    // null and handleSendMessage returned silently — the send never fired.
    getAuthToken.mockReturnValue('tok-existing');
    fetchMe.mockResolvedValue({ id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' });
    fetchConversations.mockResolvedValue([]);
    sendChatMessage.mockResolvedValue({});

    const { container } = render(<App />);

    await waitFor(() => expect(fetchConversations).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector('.chat-textarea')).toBeTruthy());

    fireEvent.change(container.querySelector('.chat-textarea'), {
      target: { value: 'Первый вопрос после логина' },
    });
    fireEvent.submit(container.querySelector('.input-form'));

    await waitFor(() => expect(sendChatMessage).toHaveBeenCalledTimes(1));
  });
});

it('plays the first duel in the intro only, then in the header on later entries', async () => {
  const { container } = render(<App />);
  await waitFor(() => expect(container.querySelector('.chat-textarea')?.disabled).toBe(false));
  const toggle = () => fireEvent.click(container.querySelector('.settings-actions .arena-toggle'));
  const animatedHeader = () => container.querySelector('.arena-context .arena-mark[data-animate]');
  toggle();
  expect(container.querySelector('.arena-intro-card .arena-mark[data-animate]')).toBeTruthy();
  expect(animatedHeader()).toBeNull();
  fireEvent.click(container.querySelector('.arena-intro-ok'));
  expect(container.querySelector('.arena-intro-card')).toBeNull();
  expect(animatedHeader()).toBeNull();
  toggle();
  toggle();
  expect(container.querySelector('.arena-intro-card')).toBeNull();
  expect(animatedHeader()).toBeTruthy();
});

describe('App — confirmed privacy choices', () => {
  const docs = [{ kind: 'personal_data_consent', version: '2.0' }];
  const off = { serviceAndHistory: true, menoImprovement: false };
  const on = { serviceAndHistory: true, menoImprovement: true };

  beforeEach(() => {
    getPrivacySettings.mockResolvedValue({ ...off, serviceAndHistory: false });
    getLegalDocuments.mockResolvedValue(docs);
  });

  it('asks again for a missed write without replaying an old browser flag', async () => {
    localStorage.setItem('meno.consentDecided', '1');
    render(<App />);
    await screen.findByRole('button', { name: 'Продолжить' });
    expect(patchPrivacySettings).not.toHaveBeenCalled();
  });

  it('waits for acknowledgement, then commits the choice once', async () => {
    let finish;
    patchPrivacySettings.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    render(<App />);
    const yes = await screen.findByRole('button', { name: 'Продолжить' });
    fireEvent.click(yes);
    expect(yes.disabled).toBe(true);
    fireEvent.click(yes);
    expect(localStorage.getItem('meno.consentDecided')).toBeNull();
    await act(async () => { finish(on); });
    expect(patchPrivacySettings).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('meno.consentDecided')).toBe('1');
    expect(screen.queryByText('Правила использования сервиса')).toBeNull();
  });

  it('lets the user retry after a missing document without assuming permission', async () => {
    getLegalDocuments.mockResolvedValue([]);
    patchPrivacySettings.mockResolvedValue(off);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
    await screen.findByRole('alert');
    expect(patchPrivacySettings).not.toHaveBeenCalled();
    expect(localStorage.getItem('meno.consentDecided')).toBeNull();
    getLegalDocuments.mockResolvedValue(docs);
    fireEvent.click(screen.getByText('Не сейчас'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(patchPrivacySettings).toHaveBeenCalledWith({
      documentVersion: '2.0', serviceAndHistory: true, menoImprovement: false, source: 'consent_modal_defer',
    });
    expect(Number(localStorage.getItem('meno.consentDeferredUntil'))).toBeGreaterThan(Date.now());
    expect(localStorage.getItem('meno.consentDecided')).toBeNull();
  });

  it.each([true, false])('moves the switch immediately while saving %s, then confirms once', async (next) => {
    let finish;
    getPrivacySettings.mockResolvedValue(next ? off : on);
    patchPrivacySettings.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { container } = render(<App />);
    fireEvent.click(container.querySelector('.sidebar-settings-btn'));
    fireEvent.click(container.querySelector('.settings-data-row'));
    const toggle = container.querySelector('.settings-improvement-toggle');
    await waitFor(() => expect(toggle.disabled).toBe(false));
    expect(toggle.checked).toBe(!next);
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(next);
    expect(toggle.getAttribute('aria-busy')).toBe('true');
    expect(toggle.disabled).toBe(true);
    expect(localStorage.getItem('meno.consentDecided')).toBeNull();
    await act(async () => { finish(next ? on : off); });
    expect(patchPrivacySettings).toHaveBeenCalledTimes(1);
    expect(toggle.checked).toBe(next);
    expect(toggle.disabled).toBe(false);
    expect(localStorage.getItem('meno.consentDecided')).toBe('1');
  });

  it('retains the last confirmed toggle on failure, including failed revocation', async () => {
    getPrivacySettings.mockResolvedValue(on);
    patchPrivacySettings.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(off);
    const { container } = render(<App />);
    fireEvent.click(container.querySelector('.sidebar-settings-btn'));
    fireEvent.click(container.querySelector('.settings-data-row'));
    const toggle = container.querySelector('.settings-improvement-toggle');
    await waitFor(() => expect(toggle.checked).toBe(true));
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(false);
    await screen.findByRole('alert');
    expect(toggle.checked).toBe(true);
    expect(localStorage.getItem('meno.consentDecided')).toBeNull();
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('App — registration is one consent to purposes 1-3', () => {
  it('records menoImprovement:true (source registration) once the consent box is checked', async () => {
    // The mandatory registration checkbox grants purposes 1-3 in one act, so the
    // improvement toggle (purpose 3) must start ON — this is the exact wire whose
    // previous `false` left the Settings toggle unchecked after accepting consent.
    getLegalDocuments.mockResolvedValue([{ kind: 'personal_data_consent', version: '2.0' }]);
    register.mockResolvedValue({
      token: 'tok-new',
      user: { id: 'u2', email: 'new@nsu.ru', nickname: null },
    });
    patchPrivacySettings.mockResolvedValue({ serviceAndHistory: true, menoImprovement: true });
    fetchConversations.mockResolvedValue([]);
    fetchConversation.mockResolvedValue({ turns: [] });

    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.auth-signin-btn')).toBeTruthy());

    fireEvent.click(container.querySelector('.auth-signin-btn'));
    fireEvent.click(container.querySelectorAll('.auth-tab')[1]); // register tab
    fireEvent.change(container.querySelector('.auth-card input[type="email"]'), {
      target: { value: 'new@nsu.ru' },
    });
    fireEvent.change(container.querySelector('.auth-card input[type="password"]'), {
      target: { value: 'secret123' },
    });
    fireEvent.click(container.querySelector('.auth-consent-check input[type="checkbox"]'));
    fireEvent.submit(container.querySelector('.auth-form'));

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(patchPrivacySettings).toHaveBeenCalledWith(
        expect.objectContaining({
          documentVersion: '2.0',
          serviceAndHistory: true,
          menoImprovement: true,
          source: 'registration',
        }),
      ),
    );
  });
});

describe('App — an untouched first chat is not listed until it holds a message', () => {
  it('shows an empty sidebar (no deletable "New Conversation") for a fresh guest, while the composer still works', async () => {
    // Fresh guest: no stored chats. initData seeds a draft so the composer has a
    // target, but a never-sent draft must NOT appear in the list — before the first
    // message there is no conversation to show, and nothing to offer a delete on.
    getAuthToken.mockReturnValue(null);
    fetchMe.mockResolvedValue(null);

    const { container } = render(<App />);

    // Composer is live (the draft exists as the send target)...
    await waitFor(() => expect(container.querySelector('.chat-textarea')).toBeTruthy());
    // ...but the sidebar list is empty: no chat rows, no delete buttons, empty-state shown.
    expect(container.querySelector('.chat-list-item')).toBeNull();
    expect(container.querySelector('.delete-chat-btn')).toBeNull();
    expect(container.querySelector('.no-chats-msg')).toBeTruthy();
    // And no stray English "New Conversation" leaked into the UI.
    expect(screen.queryByText('New Conversation')).toBeNull();
  });
});

describe('App — opening a not-yet-loaded conversation', () => {
  it('fetches its content exactly once, even across unrelated re-renders and updates to the same chat', async () => {
    // Two models so a mid-load model switch (below) has something to switch
    // to — both vllm so they render in the dropdown's default (unexpanded) group.
    const MODEL2 = { id: 'm2', display_name: 'Model 2', stand_id: 'ragu', provider: 'vllm' };
    fetchModels.mockResolvedValue({ models: [MODEL, MODEL2], coreModelId: 'm1' });
    refreshModels.mockResolvedValue({ models: [MODEL, MODEL2], coreModelId: 'm1' });

    // A returning signed-in user: a stored token verified on mount, rather
    // than an interactive sign-in — exercises the cold-start path too.
    getAuthToken.mockReturnValue('tok-existing');
    fetchMe.mockResolvedValue({ id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' });
    fetchConversations.mockResolvedValue([
      { id: 'srv-1', preview: 'Chat One', updated_at: '2026-07-20T00:00:00Z' },
      { id: 'srv-2', preview: 'Chat Two', updated_at: '2026-07-19T00:00:00Z' },
    ]);

    // srv-1 is newest, so the "pick an active chat" effect auto-opens it —
    // let that resolve trivially. srv-2's fetch is held open under our
    // control so we can force re-renders while it's still in flight.
    let resolveSrv2;
    const srv2Promise = new Promise((resolve) => { resolveSrv2 = resolve; });
    fetchConversation.mockImplementation((id) => (
      id === 'srv-2' ? srv2Promise : Promise.resolve({ turns: [] })
    ));

    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByText('Chat Two')).toBeTruthy());

    const callsForSrv2 = () => fetchConversation.mock.calls.filter(([id]) => id === 'srv-2').length;

    // Open the not-yet-loaded conversation.
    fireEvent.click(screen.getByText('Chat Two'));
    await waitFor(() => expect(callsForSrv2()).toBe(1));

    // While pending, the not-yet-loaded state is visible (see ChatArea's
    // isLoadingConversation) rather than the ordinary empty-chat welcome.
    expect(screen.getByText('Восстанавливаем историю чата…')).toBeTruthy();

    // Baseline: an App re-render with nothing to do with this chat (a plain
    // theme toggle, touching no chat state at all) must not refetch.
    const themeToggle = container.querySelector('.theme-toggle');
    fireEvent.click(themeToggle);
    fireEvent.click(themeToggle);
    expect(callsForSrv2()).toBe(1);

    // The actual regression guard: selecting a different model calls
    // setActiveChats on the ACTIVE chat (still srv-2, still loading) via
    // updateActiveChatRuntimeConfig — this genuinely produces a brand-new
    // serverChats array reference (updateChatById finds srv-2 and replaces
    // it), same as an unrelated chat's streamed token used to. Before this
    // was fixed, the load effect depended on that array directly and
    // restarted the fetch on every such change; it must now depend on the
    // loaded/not-loaded boolean instead and stay put.
    fireEvent.click(container.querySelector('.model-dropdown-trigger'));
    fireEvent.click(screen.getByText('Model 2'));
    expect(callsForSrv2()).toBe(1);

    resolveSrv2({
      turns: [
        { kind: 'user', content: 'Q2', created_at: 'x' },
        {
          kind: 'answer', content: 'A2', created_at: 'x', model: 'm1',
          request_id: 'r2', sources: [], feedback: null,
        },
      ],
    });

    await waitFor(() => expect(screen.getByText('A2')).toBeTruthy());
    expect(callsForSrv2()).toBe(1);
    // The model picked while loading stays, rather than the one the last answer came from (m1).
    expect(container.querySelector('.version-trigger-model').textContent).toBe('Model 2');
  });
});

describe('App — a signed-in user\'s conversation list fails to load', () => {
  it('shows a could-not-load notice instead of claiming the history is empty, and does not crash', async () => {
    // null (not []) is fetchConversations' failure signal — see services/api.js.
    fetchConversations.mockResolvedValue(null);
    login.mockResolvedValue({
      token: 'tok-1',
      user: { id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' },
    });

    const { container } = render(<App />);

    fireEvent.click(container.querySelector('.auth-signin-btn'));
    fireEvent.change(container.querySelector('.auth-card input[type="email"]'), {
      target: { value: 'demo@nsu.ru' },
    });
    fireEvent.change(container.querySelector('.auth-card input[type="password"]'), {
      target: { value: 'secret123' },
    });
    fireEvent.submit(container.querySelector('.auth-form'));

    // Would throw on summaries.map(...) if the null weren't guarded against.
    await waitFor(() => expect(screen.getByText(/Не удалось загрузить историю/i)).toBeTruthy());
    expect(screen.queryByText('Нет недавних чатов')).toBeNull();
  });

  it('clears the failure notice once a later load succeeds (sign out, sign back in)', async () => {
    fetchConversations.mockResolvedValueOnce(null);
    login.mockResolvedValue({
      token: 'tok-1',
      user: { id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' },
    });

    const { container } = render(<App />);

    fireEvent.click(container.querySelector('.auth-signin-btn'));
    fireEvent.change(container.querySelector('.auth-card input[type="email"]'), {
      target: { value: 'demo@nsu.ru' },
    });
    fireEvent.change(container.querySelector('.auth-card input[type="password"]'), {
      target: { value: 'secret123' },
    });
    fireEvent.submit(container.querySelector('.auth-form'));
    await waitFor(() => expect(screen.getByText(/Не удалось загрузить историю/i)).toBeTruthy());

    // Sign out, then back in — this time the fetch succeeds. A returning user who
    // reconnects must not still be told the earlier load failed.
    fireEvent.click(container.querySelector('.auth-chip'));
    fireEvent.click(container.querySelector('.auth-menu-item'));
    fetchConversations.mockResolvedValue([
      { id: 'srv-1', preview: 'Chat One', updated_at: '2026-07-20T00:00:00Z' },
    ]);
    fireEvent.click(container.querySelector('.auth-signin-btn'));
    fireEvent.change(container.querySelector('.auth-card input[type="email"]'), {
      target: { value: 'demo@nsu.ru' },
    });
    fireEvent.change(container.querySelector('.auth-card input[type="password"]'), {
      target: { value: 'secret123' },
    });
    fireEvent.submit(container.querySelector('.auth-form'));

    await waitFor(() => expect(screen.getByText('Chat One')).toBeTruthy());
    expect(screen.queryByText(/Не удалось загрузить историю/i)).toBeNull();
  });
});

describe('App — a chat action during token verification', () => {
  it('does not create a phantom local chat while a returning session is still verifying', async () => {
    // A returning signed-in user whose token verification we hold open —
    // auth.ready is false and isAuthenticated is (necessarily) also false,
    // exactly the window setActiveChats and visibleChats used to disagree on.
    getAuthToken.mockReturnValue('tok-existing');
    let resolveFetchMe;
    fetchMe.mockImplementation(() => new Promise((resolve) => { resolveFetchMe = resolve; }));
    fetchConversations.mockResolvedValue([
      { id: 'srv-1', preview: 'Server Chat', updated_at: '2026-07-20T00:00:00Z' },
    ]);
    fetchConversation.mockResolvedValue({ turns: [] });

    const { container } = render(<App />);

    // While verifying: visibleChats renders EMPTY_CHATS — not even the local
    // chat `initData` hydrates at mount — matching the shared-computer
    // protection the design describes.
    await waitFor(() => expect(screen.getByText('Нет недавних чатов')).toBeTruthy());

    // `initData`'s hydration of the local (guest) list runs regardless of
    // auth state and persists it via the saveChats effect — independent of
    // anything this test does. Let that settle first so the baseline below
    // isn't racing it: otherwise a "before" read taken too early would read
    // 0, and the hydration landing between the read and the click would look
    // exactly like a phantom chat from the click when it is not one.
    const storedCount = () => JSON.parse(localStorage.getItem('meno_core_chats') || '[]').length;
    await waitFor(() => expect(storedCount()).toBe(1));

    // Press "New Chat" during this window. Before setActiveChats was gated on
    // auth.ready, this routed on isAuthenticated alone (false — no user yet)
    // and wrote straight into `chats`, persisting a SECOND, guest chat to
    // localStorage that would then vanish the instant auth resolved and
    // rendering flipped to serverChats.
    fireEvent.click(container.querySelector('.new-chat-btn-icon'));
    expect(storedCount()).toBe(1);

    resolveFetchMe({ id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' });

    await waitFor(() => expect(screen.getByText('Server Chat')).toBeTruthy());
    expect(storedCount()).toBe(1);
  });
});

function seedAnsweredChat() {
  saveChats([{
    id: 'guest-1',
    title: 'Вопрос про НГУ',
    messages: [
      { role: 'user', content: 'Вопрос про НГУ' },
      { role: 'assistant', content: 'Ответ Менона', completionId: 'c1', isStreaming: false },
    ],
    updatedAt: Date.now(),
    runtimeConfig: { modelId: '', knowledgeBaseId: '', sessionId: 'guest-1' },
  }]);
}

describe('App — survey answer confirmed', () => {
  it('keeps the modal until the server confirms, thanks, and closes it by itself', async () => {
    seedAnsweredChat();
    shouldShowSurvey.mockReturnValue(true);
    let resolveSurvey;
    submitSurvey.mockReturnValue(new Promise((resolve) => { resolveSurvey = resolve; }));

    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByText('Ответ Менона')).toBeTruthy());
    fireEvent.click(container.querySelector('.new-chat-btn-icon'));
    await waitFor(() => expect(screen.getByText('Будете ли пользоваться Меноном для похожих вопросов?')).toBeTruthy());

    fireEvent.click(screen.getByText('Да'));
    expect(submitSurvey).toHaveBeenCalledWith({ sessionId: 'guest-1', answer: 'yes' });
    expect(screen.getByText('Будете ли пользоваться Меноном для похожих вопросов?')).toBeTruthy();
    expect(screen.queryByText('Спасибо за отзыв!')).toBeNull();

    await act(async () => { resolveSurvey({}); });
    expect(screen.getByText('Спасибо за отзыв!')).toBeTruthy();

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 5000 });
    expect(submitSurvey).toHaveBeenCalledTimes(1);
  });
});

describe('App — survey submission refused by ownership (404)', () => {
  it('shows the ownership refusal instead of staying silent, and still never nags twice', async () => {
    seedAnsweredChat();
    shouldShowSurvey.mockReturnValue(true);
    submitSurvey.mockRejectedValue(Object.assign(new Error('Not found'), { httpStatus: 404 }));

    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByText('Ответ Менона')).toBeTruthy());

    // Leave the answered chat — fires the survey-on-leave effect for guest-1.
    fireEvent.click(container.querySelector('.new-chat-btn-icon'));
    await waitFor(() => expect(screen.getByText('Будете ли пользоваться Меноном для похожих вопросов?')).toBeTruthy());

    fireEvent.click(screen.getByText('Да'));

    // The modal waits for the server and explains the refusal there (no retry: it cannot help).
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toMatch(/принадлежит другому профилю/i));
    expect(submitSurvey).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull();

    // Closing it after an answer never reports a skip on top of it.
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('Будете ли пользоваться Меноном для похожих вопросов?')).toBeNull());
    expect(submitSurvey).toHaveBeenCalledTimes(1);

    // Back to guest-1: the refusal is also kept on the answer, not silently discarded.
    fireEvent.click(screen.getByText('Вопрос про НГУ'));
    await waitFor(() => expect(screen.getByText(/принадлежит другому профилю/i)).toBeTruthy());

    // Leaving guest-1 again must NOT reopen the survey — refused or not, it is surveyed.
    fireEvent.click(container.querySelector('.new-chat-btn-icon'));
    expect(screen.queryByText('Будете ли пользоваться Меноном для похожих вопросов?')).toBeNull();
  });

  it('does not attach a notice for a failure other than the ownership 404', async () => {
    seedAnsweredChat();
    shouldShowSurvey.mockReturnValue(true);
    submitSurvey.mockRejectedValue(Object.assign(new Error('Server error'), { httpStatus: 500 }));

    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByText('Ответ Менона')).toBeTruthy());

    fireEvent.click(container.querySelector('.new-chat-btn-icon'));
    await waitFor(() => expect(screen.getByText('Будете ли пользоваться Меноном для похожих вопросов?')).toBeTruthy());
    fireEvent.click(screen.getByText('Да'));

    // A generic failure: a short error with a retry in the modal, no thanks.
    await waitFor(() => expect(screen.getByText('Не удалось отправить ответ.')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeTruthy();
    expect(screen.queryByText('Спасибо за отзыв!')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('Будете ли пользоваться Меноном для похожих вопросов?')).toBeNull());
    expect(submitSurvey).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('Вопрос про НГУ'));
    expect(screen.queryByText(/принадлежит другому профилю/i)).toBeNull();
  });

  it('does not overwrite an existing notice on the last message with the survey refusal', async () => {
    // hadAnswer is satisfied by the FIRST answer (completionId 'c1'); the LAST message is a
    // second turn that already failed and is sitting there with its own notice + retry —
    // e.g. the user left without pressing "Retry". The survey notice must not clobber it.
    saveChats([{
      id: 'guest-1',
      title: 'Диалог с ошибкой',
      messages: [
        { role: 'user', content: 'Первый вопрос' },
        { role: 'assistant', content: 'Первый ответ', completionId: 'c1', isStreaming: false },
        { role: 'user', content: 'Второй вопрос' },
        {
          role: 'assistant', content: '', isStreaming: false, interrupted: true,
          notice: { kind: 'error', key: 'botUnavailable' }, retry: { userText: 'Второй вопрос' },
        },
      ],
      updatedAt: Date.now(),
      runtimeConfig: { modelId: '', knowledgeBaseId: '', sessionId: 'guest-1' },
    }]);
    shouldShowSurvey.mockReturnValue(true);
    submitSurvey.mockRejectedValue(Object.assign(new Error('Not found'), { httpStatus: 404 }));

    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByText(/не удалось завершить ответ/i)).toBeTruthy());

    fireEvent.click(container.querySelector('.new-chat-btn-icon'));
    await waitFor(() => expect(screen.getByText('Будете ли пользоваться Меноном для похожих вопросов?')).toBeTruthy());
    fireEvent.click(screen.getByText('Да'));
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toMatch(/принадлежит другому профилю/i));
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('Будете ли пользоваться Меноном для похожих вопросов?')).toBeNull());
    expect(submitSurvey).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('Диалог с ошибкой'));
    await waitFor(() => expect(screen.getByText(/не удалось завершить ответ/i)).toBeTruthy());
    expect(screen.queryByText(/принадлежит другому профилю/i)).toBeNull();
  });
});

describe('App — continuing a restored chat that contains an arena round', () => {
  it('sends a content-bearing history instead of the raw arena message (422 regression)', async () => {
    // A signed-in, returning user (cold start, like the "not-yet-loaded
    // conversation" test above) whose one server conversation contains an
    // arena round — exactly conversationRestore.js's ArenaTurn shape.
    getAuthToken.mockReturnValue('tok-existing');
    fetchMe.mockResolvedValue({ id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' });
    fetchConversations.mockResolvedValue([
      { id: 'srv-1', preview: 'Первый вопрос', updated_at: '2026-07-20T00:00:00Z' },
    ]);
    fetchConversation.mockResolvedValue({
      turns: [
        { kind: 'user', content: 'Первый вопрос', created_at: 'x' },
        {
          kind: 'arena',
          content: 'Ответ A',
          created_at: 'x',
          winner: 'a',
          turn_index: 0,
          sides: [
            { key: 'a', model: 'm1', knowledge_base_id: 'kb1', content: 'Ответ A', sources: [] },
            { key: 'b', model: 'm2', knowledge_base_id: 'kb1', content: 'Ответ B', sources: [] },
          ],
        },
      ],
    });
    sendChatMessage.mockResolvedValue({});

    const { container } = render(<App />);
    // The restored arena bubble rendered — both answers are on screen.
    await waitFor(() => expect(screen.getByText('Ответ A')).toBeTruthy());
    expect(screen.getByText('Ответ B')).toBeTruthy();

    // Continue the chat with an ordinary message. isArenaMode defaults to
    // false (it never persists across a reload), so this goes down the
    // NORMAL send path — the one that used to forward the arena message
    // verbatim and 422 at the backend's ChatMessage schema.
    fireEvent.change(container.querySelector('.chat-textarea'), {
      target: { value: 'Продолжение разговора' },
    });
    fireEvent.submit(container.querySelector('.input-form'));

    await waitFor(() => expect(sendChatMessage).toHaveBeenCalledTimes(1));
    const { messages } = sendChatMessage.mock.calls[0][0];

    // The property that was violated: every outgoing message must carry a
    // content string — a raw arena message has none at the top level.
    expect(messages.every((m) => typeof m.content === 'string')).toBe(true);
    // Specifically: the voted (winner 'a') round collapsed to A's answer.
    expect(messages).toEqual([
      { role: 'user', content: 'Первый вопрос' },
      { role: 'assistant', content: 'Ответ A' },
      { role: 'user', content: 'Продолжение разговора' },
    ]);
  });
});

describe('App — the version picker follows the model list', () => {
  const backend = { provider: 'external', status: { state: 'available' } };
  const entry = (id, extra) => ({ id, display_name: id, ...backend, ...extra });

  it('keeps a chat in its version when its model goes away', async () => {
    localStorage.setItem('pickedModelId', 'a@menon-1.1');
    const c = entry('c', { stand_id: 'menon-1.0', stand_name: 'Menon 1.0', llm_id: 'c', llm_name: 'C' });
    const a = entry('a@menon-1.1', { stand_id: 'menon-1.1', stand_name: 'Menon 1.1', llm_id: 'a', llm_name: 'A' });
    const b = entry('b@menon-1.1', { stand_id: 'menon-1.1', stand_name: 'Menon 1.1', llm_id: 'b', llm_name: 'B' });
    fetchModels.mockResolvedValue({ models: [c, a, b], coreModelId: 'c' });
    refreshModels.mockResolvedValue({ models: [c, b], coreModelId: 'c' });

    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.version-trigger-model')?.textContent).toBe('A'));

    fireEvent.click(container.querySelector('.model-dropdown-trigger'));
    await waitFor(() => expect(container.querySelector('.version-trigger-model')?.textContent).toBe('B'));
    expect(container.querySelector('.version-trigger-version').textContent).toBe('Менон 2 Fast');
  });

  describe('after a reload, when the model a chat used is gone', () => {
    // Stored state only: a reload has no previous model list, so the version comes from
    // the `@` suffix — trusted because «menon-1.1» is a listed version.
    const v10 = entry('c', { stand_id: 'menon-1.0', stand_name: 'Menon 1.0', llm_id: 'c', llm_name: 'C' });
    const v11 = entry('a@menon-1.1', { stand_id: 'menon-1.1', stand_name: 'Menon 1.1', llm_id: 'a', llm_name: 'A' });
    const trigger = (container) => ({
      version: container.querySelector('.version-trigger-version')?.textContent,
      model: container.querySelector('.version-trigger-model')?.textContent,
    });

    beforeEach(() => {
      fetchModels.mockResolvedValue({ models: [v10, v11], coreModelId: 'c' });
      refreshModels.mockResolvedValue({ models: [v10, v11], coreModelId: 'c' });
      localStorage.setItem('pickedModelId', 'b@menon-1.1');
    });

    it('keeps a stored guest chat in its version', async () => {
      saveChats([{
        id: 'guest-1',
        title: 'Чат в 1.1',
        messages: [{ role: 'user', content: 'Привет' }],
        updatedAt: Date.now(),
        runtimeConfig: { modelId: 'b@menon-1.1', knowledgeBaseId: 'kb1', sessionId: 'guest-1' },
      }]);

      const { container } = render(<App />);
      await waitFor(() => expect(screen.getByText('Чат в 1.1')).toBeTruthy());
      await waitFor(() => expect(trigger(container).model).toBeTruthy());

      expect(trigger(container)).toEqual({ version: 'Менон 2 Fast', model: 'A' });
      expect(localStorage.getItem('pickedModelId')).toBe('b@menon-1.1'); // the pick is the person's: kept as made
    });

    it('starts a fresh visit in the version last picked', async () => {
      const { container } = render(<App />);
      await waitFor(() => expect(trigger(container).model).toBeTruthy());

      expect(trigger(container)).toEqual({ version: 'Менон 2 Fast', model: 'A' });
      expect(localStorage.getItem('pickedModelId')).toBe('b@menon-1.1');
    });

    it('opens a signed-in user\'s server chats in the version last picked', async () => {
      getAuthToken.mockReturnValue('tok-existing');
      fetchMe.mockResolvedValue({ id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' });
      fetchConversations.mockResolvedValue([
        { id: 'srv-1', preview: 'Чат с сервера', updated_at: '2026-07-20T00:00:00Z' },
      ]);
      fetchConversation.mockResolvedValue({ turns: [] });

      const { container } = render(<App />);
      await waitFor(() => expect(screen.getByText('Чат с сервера')).toBeTruthy());
      await waitFor(() => expect(trigger(container).model).toBeTruthy());

      expect(trigger(container)).toEqual({ version: 'Менон 2 Fast', model: 'A' });
      expect(localStorage.getItem('pickedModelId')).toBe('b@menon-1.1');
    });
  });

  // Without a pick of their own, a person's new chats start in the site's default, RAGU with Gemma. The key that
  // held the default (and every model a chat was opened in) as if picked is dropped, so the default reaches those who
  // came before it changed.
  describe('the default', () => {
    const v10 = entry('c', { stand_id: 'menon-1.0', stand_name: 'Menon 1.0', llm_id: 'c', llm_name: 'C' });
    const v11 = entry('gemma-4-12B-it@menon-1.1', {
      stand_id: 'menon-1.1', stand_name: 'Menon 1.1', llm_id: 'gemma-4-12B-it', llm_name: 'Gemma 4 12B',
    });
    const ragu = entry('gemma-4-12B-it@ragu', {
      stand_id: 'ragu', stand_name: 'RAGU v3k', llm_id: 'gemma-4-12B-it', llm_name: 'Gemma 4 12B',
    });
    const trigger = (container) => ({
      version: container.querySelector('.version-trigger-version')?.textContent,
      model: container.querySelector('.version-trigger-model')?.textContent,
    });
    const stored = (id, title, messages, updatedAt) => ({
      id, title, messages, updatedAt, runtimeConfig: { modelId: 'c', knowledgeBaseId: 'kb1', sessionId: id },
    });

    beforeEach(() => {
      fetchModels.mockResolvedValue({ models: [v10, v11, ragu], coreModelId: 'c' });
      refreshModels.mockResolvedValue({ models: [v10, v11, ragu], coreModelId: 'c' });
    });

    it('starts a first visit in RAGU with Gemma and stores no pick', async () => {
      const { container } = render(<App />);
      await waitFor(() => expect(trigger(container).model).toBeTruthy());

      expect(trigger(container)).toEqual({ version: 'Менон 6.3 RAGU', model: 'Gemma 4 12B' });
      expect(localStorage.getItem('pickedModelId')).toBeNull();
    });

    it('moves a returning visitor\'s empty chat to it and retires the legacy model without rewriting its answers', async () => {
      localStorage.setItem('lastUsedModelId', 'c');
      saveChats([
        stored('draft', '', [], 2000),
        stored('old', 'Старый разговор', [{ role: 'user', content: 'Привет' },
          { role: 'assistant', content: 'Старый ответ', responseModelId: 'c' }], 1000),
      ]);

      const { container } = render(<App />);
      await waitFor(() => expect(trigger(container).model).toBeTruthy());
      expect(trigger(container)).toEqual({ version: 'Менон 6.3 RAGU', model: 'Gemma 4 12B' });
      expect(localStorage.getItem('lastUsedModelId')).toBeNull();

      fireEvent.click(screen.getByText('Старый разговор'));
      await waitFor(() => expect(trigger(container).version).toBe('Менон 6.3 RAGU'));
      expect(trigger(container).model).toBe('Gemma 4 12B');
      expect(container.querySelector('.message-model-label').textContent).toBe('Менон 1 Fast · C');
    });

    it('starts a new chat in it from an old chat, and in the person\'s pick once they make one', async () => {
      saveChats([stored('old', 'Старый разговор', [{ role: 'user', content: 'Привет' }], 1000)]);

      const { container } = render(<App />);
      await waitFor(() => expect(trigger(container).version).toBe('Менон 6.3 RAGU'));

      fireEvent.click(container.querySelector('.new-chat-btn-icon'));
      await waitFor(() => expect(trigger(container)).toEqual({ version: 'Менон 6.3 RAGU', model: 'Gemma 4 12B' }));

      fireEvent.click(screen.getByText('Старый разговор'));
      await waitFor(() => expect(trigger(container).version).toBe('Менон 6.3 RAGU'));
      fireEvent.click(container.querySelector('.model-dropdown-trigger'));
      const menu = () => within(container.querySelector('.model-dropdown-menu'));
      await waitFor(() => expect(menu().getByText('Менон 2 Fast')).toBeTruthy());
      fireEvent.click(menu().getByText('Менон 2 Fast')); // its only model: picked at once
      await waitFor(() => expect(trigger(container).version).toBe('Менон 2 Fast'));
      expect(localStorage.getItem('pickedModelId')).toBe('gemma-4-12B-it@menon-1.1');

      // The empty chat made before the pick is reused, in the pick.
      expect(screen.getByText('Привет')).toBeTruthy();
      fireEvent.click(container.querySelector('.new-chat-btn-icon'));
      await waitFor(() => expect(screen.queryByText('Привет')).toBeNull());
      expect(trigger(container)).toEqual({ version: 'Менон 2 Fast', model: 'Gemma 4 12B' });
    });
  });

  // A restored conversation continues where it left off: the picker shows the model of its
  // last answer, not the one used last in some other chat.
  it('opens a restored server chat in the model of its last answer', async () => {
    const v10 = entry('c', { stand_id: 'menon-1.0', stand_name: 'Menon 1.0', llm_id: 'c', llm_name: 'C' });
    const v11 = entry('a@menon-1.1', { stand_id: 'menon-1.1', stand_name: 'Menon 1.1', llm_id: 'a', llm_name: 'A' });
    const ragu = entry('r@ragu', { stand_id: 'ragu', stand_name: 'RAGU', llm_id: 'r', llm_name: 'R' });
    fetchModels.mockResolvedValue({ models: [v10, v11, ragu], coreModelId: 'c' });
    refreshModels.mockResolvedValue({ models: [v10, v11, ragu], coreModelId: 'c' });
    localStorage.setItem('pickedModelId', 'a@menon-1.1');
    getAuthToken.mockReturnValue('tok-existing');
    fetchMe.mockResolvedValue({ id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' });
    fetchConversations.mockResolvedValue([
      { id: 'srv-1', preview: 'Какое расписание?', updated_at: '2026-07-20T00:00:00Z' },
    ]);
    fetchConversation.mockResolvedValue({
      turns: [
        { kind: 'user', content: 'Какое расписание?', created_at: 'x' },
        { kind: 'answer', content: 'Ответ RAGU', model: 'r@ragu', request_id: 'run-1', sources: [], created_at: 'x' },
      ],
    });

    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByText('Ответ RAGU')).toBeTruthy());
    await waitFor(() => expect(container.querySelector('.version-trigger-version')?.textContent).toBe('Менон 6.3 RAGU'));
    expect(container.querySelector('.version-trigger-model').textContent).toBe('R');
    expect(container.querySelector('.message-model-label').textContent).toBe('Менон 6.3 RAGU · R');
  });

  it('shows a model that turned unreachable after the menu refreshes', async () => {
    const m1 = { id: 'm1', display_name: 'Model 1', stand_id: 'ragu', provider: 'vllm', status: { state: 'available' } };
    const m2 = { id: 'm2', display_name: 'Model 2', stand_id: 'ragu', provider: 'vllm', status: { state: 'available' } };
    fetchModels.mockResolvedValue({ models: [m1, m2], coreModelId: 'm1' });
    refreshModels.mockResolvedValue({
      models: [m1, { ...m2, status: { state: 'unreachable' } }],
      coreModelId: 'm1',
    });

    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.model-dropdown-trigger')).toBeTruthy());
    fireEvent.click(container.querySelector('.model-dropdown-trigger'));
    await waitFor(() => expect(screen.getByText('Model 2').closest('button').disabled).toBe(true));
  });
});

// The header of an answer that ended early shows how long it really ran — from the
// request to the stop (or the failure) — not only the stages that had finished.
describe('App — the time an ended answer ran', () => {
  const T0 = 1_800_000_000_000;
  let now;

  beforeEach(() => {
    now = T0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => { vi.mocked(Date.now).mockRestore(); });

  // A stream that ran one stage (0.3 s), started generating, and then hangs; the
  // returned `fail` makes it fail instead, and the stop button aborts it.
  function hangingStream() {
    let fail;
    sendChatMessage.mockImplementation(({ onEvent, signal }) => new Promise((resolve, reject) => {
      onEvent({ type: 'stage', stage: 'query_rewrite', status: 'started' });
      onEvent({ type: 'stage', stage: 'query_rewrite', status: 'completed', durationMs: 300 });
      onEvent({ type: 'stage', stage: 'generation', status: 'started' });
      onEvent({ type: 'content', fullContent: 'Начало ответа' });
      signal.addEventListener('abort', () => reject(Object.assign(new Error('stopped'), { code: 'user_stopped' })));
      fail = () => reject(Object.assign(new Error('boom'), { code: 'internal_error' }));
    }));
    return { fail: () => fail() };
  }

  async function ask(container) {
    await waitFor(() => expect(container.querySelector('.chat-textarea')).toBeTruthy());
    fireEvent.change(container.querySelector('.chat-textarea'), { target: { value: 'Вопрос' } });
    fireEvent.submit(container.querySelector('.input-form'));
    await waitFor(() => expect(screen.getByText('Начало ответа')).toBeTruthy());
  }

  it('says "Остановлено · 4.1 с" when stopped 4.1 s after the request', async ({ onTestFinished }) => {
    hangingStream();
    const { container } = render(<App />);
    await ask(container);
    now = T0 + 4100;
    const errors = vi.spyOn(console, 'error');
    onTestFinished(() => errors.mockRestore());
    fireEvent.click(container.querySelector('.send-btn.stop'));
    await waitFor(() => expect(container.querySelector('.agent-thinking-summary').textContent).toBe('Остановлено · 4.1 с'));
    expect(errors).not.toHaveBeenCalled();
  });

  it('says how long it ran before a failure, too', async () => {
    const stream = hangingStream();
    const { container } = render(<App />);
    await ask(container);
    now = T0 + 4100;
    stream.fail();
    await waitFor(() => expect(container.querySelector('.agent-thinking-summary').textContent).toBe('Обработка заняла 4.1 сек'));
  });
});

describe('App — ordinary Gemma chat and Arena routing', () => {
  const gemma = (llm_id, llm_name) => ({
    id: llm_id + '@ragu', llm_id, llm_name, provider: 'external',
    stand_id: 'ragu', stand_name: 'RAGU', arena: true, status: { state: 'available' },
  });
  const primary = gemma('gemma-4-26B-A4B-it', 'Gemma 4 26B');
  const reserve = gemma('gemma-4-12B-it', 'Gemma 4 12B');
  const models = [reserve, primary];
  const send = async (container, calls = 1) => {
    fireEvent.change(container.querySelector('.chat-textarea'), { target: { value: 'Дальше' } });
    fireEvent.submit(container.querySelector('.input-form'));
    await waitFor(() => expect(sendChatMessage).toHaveBeenCalledTimes(calls));
    return sendChatMessage.mock.calls.map(([payload]) => payload);
  };

  beforeEach(() => {
    localStorage.setItem('pickedModelId', reserve.id);
    fetchModels.mockResolvedValue({ models });
    refreshModels.mockResolvedValue({ models });
    sendChatMessage.mockImplementation(async ({ onEvent }) => {
      onEvent({ type: 'content', fullContent: 'Ответ' });
      return { content: 'Ответ' };
    });
  });

  it('upgrades a saved pick and an old local chat without offering a separate 12B item', async () => {
    saveChats([{
      id: 'legacy', title: 'Тест', updatedAt: Date.now(),
      runtimeConfig: { modelId: reserve.id, knowledgeBaseId: KB.id, sessionId: 'legacy' },
      messages: [{ role: 'user', content: 'Начало' }, { role: 'assistant', content: 'Старый ответ', responseModelId: reserve.id }],
    }]);
    const { container } = render(<App />);
    // A cached answer may render before the asynchronous model catalogue arrives.
    await waitFor(() => {
      expect(screen.getByText('Старый ответ')).toBeTruthy();
      expect(container.querySelector('.version-trigger-model')?.textContent).toBe(primary.llm_name);
    });
    fireEvent.click(container.querySelector('.model-dropdown-trigger'));
    expect(container.querySelector('.model-choices')).toBeNull();
    expect(container.querySelector('.message-model-label').textContent).toContain('Gemma 4 12B');
    const [payload] = await send(container);
    expect(payload.modelId).toBe(primary.id);
    expect(payload.messages[1].content).toBe('Старый ответ');
  });

  it('restores a server conversation without sending the next turn to its old 12B id', async () => {
    getAuthToken.mockReturnValue('tok-existing');
    fetchMe.mockResolvedValue({ id: 'u1', email: 'demo@nsu.ru', nickname: 'Demo' });
    fetchConversations.mockResolvedValue([{ id: 'srv', preview: 'Начало', updated_at: '2026-07-20T00:00:00Z' }]);
    fetchConversation.mockResolvedValue({ turns: [
      { kind: 'user', content: 'Начало', created_at: 'x' },
      { kind: 'answer', content: 'Старый ответ', model: reserve.id, request_id: 'run', sources: [], created_at: 'x' },
    ] });
    const { container } = render(<App />);
    await waitFor(() => expect(screen.getByText('Старый ответ')).toBeTruthy());
    expect(container.querySelector('.message-model-label').textContent).toBe('Менон 6.3 RAGU · Gemma 4 12B');
    const [payload] = await send(container);
    expect(payload.modelId).toBe(primary.id);
    expect(payload.sessionId).toBe('srv');
  });

  it('rechecks a reserve-only tab before sending without opening the picker', async () => {
    fetchModels.mockResolvedValue({ models: [reserve] });
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.chat-textarea')).toBeTruthy());
    const [first] = await send(container);
    expect(first.modelId).toBe(primary.id);
    await waitFor(() => expect(container.querySelector('.version-trigger-model')?.textContent).toBe(primary.llm_name));
    const [, second] = await send(container, 2);
    expect(second.modelId).toBe(primary.id);
    expect(refreshModels).toHaveBeenCalledTimes(1);
  });

  it('does not change stand when the refreshed catalogue is incomplete', async () => {
    fetchModels.mockResolvedValue({ models: [reserve] });
    refreshModels.mockResolvedValue({ models: [{ ...primary, id: primary.llm_id + '@menon-1.1' }] });
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.chat-textarea')).toBeTruthy());
    const [first] = await send(container);
    expect(first.modelId).toBe(reserve.id);
  });

  it('uses the reserve when the primary is unavailable and returns after a catalogue refresh', async () => {
    const unavailable = { models: [reserve, { ...primary, status: { state: 'unreachable' } }] };
    fetchModels.mockResolvedValue(unavailable);
    refreshModels.mockResolvedValueOnce(unavailable);
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.chat-textarea')).toBeTruthy());
    const [first] = await send(container);
    expect(first.modelId).toBe(reserve.id);
    fireEvent.click(container.querySelector('.model-dropdown-trigger'));
    await waitFor(() => expect(container.querySelector('.version-trigger-model')?.textContent).toBe(primary.llm_name));
    const [, second] = await send(container, 2);
    expect(second.modelId).toBe(primary.id);
  });

  it('keeps a draft on a double outage, never sends it to legacy and resumes on recovery', async () => {
    const down = models.map(model => ({ ...model, status: { state: 'unreachable' } }));
    const legacy = { ...primary, id: primary.llm_id, stand_id: 'menon-1.0' };
    refreshModels.mockResolvedValueOnce({ models: [legacy, ...down] }).mockResolvedValue({ models });
    const { container } = render(<App />);
    const input = container.querySelector('.chat-textarea');
    const trigger = container.querySelector('.model-dropdown-trigger');
    await waitFor(() => expect(input.disabled).toBe(false));
    fireEvent.change(input, { target: { value: 'Черновик' } });
    fireEvent.click(trigger);
    await waitFor(() => expect(input.disabled).toBe(true));
    expect(container.querySelector('.version-row').disabled).toBe(true);
    expect(container.querySelectorAll('.version-row')).toHaveLength(1);
    fireEvent.submit(container.querySelector('.input-form'));
    expect(sendChatMessage).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(trigger);
    await waitFor(() => expect(input.disabled).toBe(false));
    expect(input.value).toBe('Черновик');
    fireEvent.submit(container.querySelector('.input-form'));
    await waitFor(() => expect(sendChatMessage).toHaveBeenCalledTimes(1));
    expect(sendChatMessage.mock.calls[0][0].modelId).toBe(primary.id);
  });

  it('keeps legacy-only history visible while new requests are blocked', async () => {
    const legacy = { ...primary, id: primary.llm_id, stand_id: 'menon-1.0' };
    fetchModels.mockResolvedValue({ models: [legacy] });
    saveChats([{ id: 'old', updatedAt: Date.now(), title: 'Архив', runtimeConfig: { modelId: legacy.id },
      messages: [{ role: 'user', content: 'Вопрос' }, { role: 'assistant', content: 'Раньше', responseModelId: legacy.id }] }]);
    const { container } = render(<App />);
    await screen.findByText('Раньше');
    expect(container.querySelector('.message-model-label').textContent).toBe('Менон 1 Fast · Gemma 4 26B');
    expect(container.querySelector('.chat-textarea').disabled).toBe(true);
    expect(sendChatMessage).not.toHaveBeenCalled();
  });

  it('still sends both distinct model ids in Arena', async () => {
    localStorage.setItem('meno.arenaIntroSeen', '1');
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.version-trigger-model')?.textContent).toBe(primary.llm_name));
    fireEvent.click(container.querySelector('.arena-toggle'));
    const calls = await send(container, 2);
    expect(calls.every(p => p.arena)).toBe(true);
    expect(calls.map(p => p.modelId).sort()).toEqual([reserve.id, primary.id].sort());
  });
});
