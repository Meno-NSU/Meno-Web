// Regression tests for the arena vote-spam bug.
//
// Before this fix, the bubble's `voted` flag never got set to `true` after a
// successful POST because the setChats updater matched messages by reference
// (`m === message`) and the optimistic update had already replaced the
// reference. With `voted` stuck on `false`, the vote buttons stayed visible
// and every click sent a fresh POST that landed in the leaderboard.
//
// The fix: tag each arena bubble with a stable `bubbleId` at creation, and
// match by id in setChats. Plus a synchronous `submittedRef` guard so even
// rapid double-clicks within one render cycle can only fire one POST.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { render, fireEvent, screen, waitFor, act } from '@testing-library/react';
import { ArenaMessageBubble } from './ChatArea.jsx';

function makeBubble({ bubbleId = 'bubble-1' } = {}) {
    return {
        role: 'assistant',
        isArena: true,
        arenaData: {
            bubbleId,
            a: { model: 'm-a', kb: 'kb-1', content: 'A text' },
            b: { model: 'm-b', kb: 'kb-1', content: 'B text' },
            voted: false,
            winner: null,
        },
    };
}

function makeChats(bubble) {
    return [
        {
            id: 'chat-1',
            messages: [{ role: 'user', content: 'q' }, bubble],
        },
    ];
}

describe('ArenaMessageBubble vote handling', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('marks the bubble voted=true after a successful POST (regression: stale-ref bug)', async () => {
        const bubble = makeBubble();
        bubble.arenaData.a.participantReceipt = 'signed-a';
        bubble.arenaData.b.participantReceipt = 'signed-b';
        let chats = makeChats(bubble);
        const setChats = vi.fn((updater) => { chats = updater(chats); });
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);

        render(
            <ArenaMessageBubble
                message={bubble}
                chatId="chat-1"
                setChats={setChats}
                isGenerating={false}
                question="q"
                messagesBeforeRound={[]}
            />,
        );

        const leftBtn = screen.getByText(/Левый|Left/i);
        await act(async () => {
            fireEvent.click(leftBtn);
        });

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
            participant_receipt_a: 'signed-a', participant_receipt_b: 'signed-b',
        });
        // Both setChats calls should have run: the optimistic namesRevealed
        // update AND the success voted update. Critically, the FINAL chat
        // state must show voted=true — proving the bubble id match worked.
        const finalBubble = chats[0].messages[1];
        expect(finalBubble.arenaData.voted).toBe(true);
        expect(finalBubble.arenaData.winner).toBe('a');
        expect(finalBubble.arenaData.namesRevealed).toBe(true);
    });

    it('keeps voted=false on POST failure so user can retry', async () => {
        const bubble = makeBubble();
        let chats = makeChats(bubble);
        const setChats = vi.fn((updater) => { chats = updater(chats); });
        const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
        vi.stubGlobal('fetch', fetchMock);

        render(
            <ArenaMessageBubble
                message={bubble}
                chatId="chat-1"
                setChats={setChats}
                isGenerating={false}
                question="q"
                messagesBeforeRound={[]}
            />,
        );

        const leftBtn = screen.getByText(/Левый|Left/i);
        await act(async () => {
            fireEvent.click(leftBtn);
        });

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        const finalBubble = chats[0].messages[1];
        expect(finalBubble.arenaData.voted).toBe(false);  // retry possible
        expect(finalBubble.arenaData.namesRevealed).toBe(true);  // names stay revealed
    });

    it('refuses to vote on a legacy bubble with no bubbleId', async () => {
        const bubble = makeBubble();
        delete bubble.arenaData.bubbleId;
        const setChats = vi.fn();
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        render(
            <ArenaMessageBubble
                message={bubble}
                chatId="chat-1"
                setChats={setChats}
                isGenerating={false}
                question="q"
                messagesBeforeRound={[]}
            />,
        );

        const leftBtn = screen.getByText(/Левый|Left/i);
        await act(async () => {
            fireEvent.click(leftBtn);
        });

        expect(fetchMock).not.toHaveBeenCalled();
        expect(consoleSpy).toHaveBeenCalledWith(
            expect.stringContaining('Arena vote refused'),
        );
    });

    it('votes on the index the turn was stored under, not a recomputed one', async () => {
        // Simulates a chat restored from the server: round 1 failed and was
        // never posted, so this comparison — the third round — was stored
        // under index 2. A restored message array only ever holds the
        // comparisons that exist, so recomputing over it (arenaTurnIndex on
        // an empty messagesBeforeRound) would wrongly say 0.
        const bubble = {
            role: 'assistant',
            isArena: true,
            arenaData: {
                bubbleId: 'bubble-restored',
                turnIndex: 2,
                voted: false,
                winner: null,
                a: { model: 'qwen', kb: 'kb1', content: 'A' },
                b: { model: 'llama', kb: 'kb1', content: 'B' },
            },
        };
        const setChats = vi.fn();
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);

        render(
            <ArenaMessageBubble
                message={bubble}
                chatId="chat-1"
                setChats={setChats}
                isGenerating={false}
                question="q"
                messagesBeforeRound={[]}
            />,
        );

        const leftBtn = screen.getByText(/Левый|Left/i);
        await act(async () => {
            fireEvent.click(leftBtn);
        });

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        const [, options] = fetchMock.mock.calls[0];
        expect(JSON.parse(options.body)).toMatchObject({ turn_index: 2 });
    });

    it('falls back to the recomputed index for a comparison made in this session', async () => {
        // No stored turnIndex — this comparison was never restored, it was
        // just created live in this session — so the index must come from
        // counting arena rounds in messagesBeforeRound (one prior round here).
        const bubble = {
            role: 'assistant',
            isArena: true,
            arenaData: {
                bubbleId: 'bubble-fresh',
                voted: false,
                winner: null,
                a: { model: 'qwen', kb: 'kb1', content: 'A' },
                b: { model: 'llama', kb: 'kb1', content: 'B' },
            },
        };
        const before = [
            { role: 'user', content: 'q1' },
            { role: 'assistant', isArena: true, arenaData: { voted: true, winner: 'a', a: {}, b: {} } },
            { role: 'user', content: 'q2' },
        ];
        const setChats = vi.fn();
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);

        render(
            <ArenaMessageBubble
                message={bubble}
                chatId="chat-1"
                setChats={setChats}
                isGenerating={false}
                question="q"
                messagesBeforeRound={before}
            />,
        );

        const leftBtn = screen.getByText(/Левый|Left/i);
        await act(async () => {
            fireEvent.click(leftBtn);
        });

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        const [, options] = fetchMock.mock.calls[0];
        expect(JSON.parse(options.body)).toMatchObject({ turn_index: 1 });
    });

    it('reveals sides as "<version> · <model>" without kb ids', async () => {
        const bubble = makeBubble();
        bubble.arenaData.voted = true;
        bubble.arenaData.winner = 'a';
        bubble.arenaData.a = { model: 'gemma-4-12B-it@menon-1.1', kb: 'nsu-kb-11', content: 'A' };
        bubble.arenaData.b = { model: 'gone-model', kb: 'nsu-ragu', content: 'B' };
        const models = [{ id: 'gemma-4-12B-it@menon-1.1', stand_id: 'menon-1.1', llm_id: 'gemma-4-12B-it', llm_name: 'Gemma 4 12B' }];
        const { container } = render(
            <ArenaMessageBubble message={bubble} chatId="chat-1" setChats={vi.fn()} isGenerating={false} question="q" messagesBeforeRound={[]} models={models} />,
        );
        expect(screen.getByText('A: Менон 2 Fast · Gemma 4 12B')).toBeTruthy();
        expect(screen.getByText('B: Менон 1 Fast · gone-model')).toBeTruthy();
        expect(container.textContent).not.toMatch(/nsu-/);
    });

    it('names an unlisted stand-suffixed id by its stand, not Менон 1.0', () => {
        const bubble = makeBubble();
        bubble.arenaData.voted = true;
        bubble.arenaData.winner = 'a';
        bubble.arenaData.a = { model: 'x@ragu', kb: 'nsu-ragu', content: 'A' };
        bubble.arenaData.b = { model: 'gemma-4-12B-it@menon-1.1', kb: 'nsu-kb-11', content: 'B' };
        const { container } = render(
            <ArenaMessageBubble message={bubble} chatId="chat-1" setChats={vi.fn()} isGenerating={false} question="q" messagesBeforeRound={[]} models={[]} />,
        );
        expect(screen.getByText('A: Менон RAGU · x')).toBeTruthy();
        expect(container.textContent).not.toMatch(/Менон 1 Fast/);
        expect(screen.getByText('B: Менон 2 Fast · Gemma 4 12B')).toBeTruthy();
    });

    it.each([true, false])('reveals RAGU model names and the served graph after the vote (listed: %s)', (listed) => {
        const bubble = makeBubble();
        const kb = listed ? 'nsu-kb' : 'ragu@nsu-ragu-v6k3-r1-model-id-2026-11-20';
        bubble.arenaData.a = { model: 'gemma-4-26B-A4B-it@ragu', kb, content: 'A' };
        bubble.arenaData.b = { model: 'gemma-4-12B-it@ragu', kb, content: 'B' };
        const models = listed ? [
            { id: bubble.arenaData.a.model, stand_id: 'ragu', stand_name: 'RAGU v6k3-r1', llm_id: 'gemma-4-26B-A4B-it' },
            { id: bubble.arenaData.b.model, stand_id: 'ragu', stand_name: 'RAGU v6k3-r1', llm_id: 'gemma-4-12B-it' },
        ] : [];
        const props = { chatId: 'chat-1', setChats: vi.fn(), isGenerating: false, question: 'q', messagesBeforeRound: [], models };
        const { rerender } = render(<ArenaMessageBubble {...props} message={bubble} />);
        expect(screen.queryByText(/Gemma 4/)).toBeNull();
        rerender(<ArenaMessageBubble {...props} message={{ ...bubble, arenaData: { ...bubble.arenaData, voted: true, winner: 'b' } }} />);
        expect(screen.getByText('A: Менон 6.3 RAGU · Gemma 4 26B')).toBeTruthy();
        expect(screen.getByText('B: Менон 6.3 RAGU · Gemma 4 12B')).toBeTruthy();
    });

    it('renders a restored voted side with a null model as a dash', () => {
        const bubble = makeBubble();
        bubble.arenaData.voted = true;
        bubble.arenaData.winner = 'b';
        bubble.arenaData.a = { model: null, kb: null, content: '' };
        render(
            <ArenaMessageBubble message={bubble} chatId="chat-1" setChats={vi.fn()} isGenerating={false} question="q" messagesBeforeRound={[]} models={[]} />,
        );
        expect(screen.getByText('A: —')).toBeTruthy();
        expect(screen.getByText('B: Менон 1 Fast · m-b')).toBeTruthy();
    });
});

// The chat state lives in the parent, as in ChatArea: the patched bubble comes back as a prop.
function ArenaHarness({ initial }) {
    const [chats, setChats] = useState(makeChats(initial));
    return (
        <ArenaMessageBubble
            message={chats[0].messages[1]}
            chatId="chat-1"
            setChats={setChats}
            isGenerating={false}
            question="q"
            messagesBeforeRound={[]}
        />
    );
}

function deferred() {
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    return { promise, resolve };
}

const THANKS = 'Спасибо, что помогаете сделать Менона лучше!';
const voteButtons = () => [...document.querySelectorAll('.vote-btn')];

describe('ArenaMessageBubble vote confirmation', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('shows the vote as pending, then «Голос учтён» with the thanks once the server confirms', async () => {
        const d = deferred();
        const fetchMock = vi.fn(() => d.promise);
        vi.stubGlobal('fetch', fetchMock);
        render(<ArenaHarness initial={makeBubble()} />);

        fireEvent.click(screen.getByText('Оба хорошие'));

        const tie = screen.getByText('Оба хорошие').closest('button');
        expect(tie.getAttribute('aria-busy')).toBe('true');
        expect(voteButtons().every((b) => b.disabled)).toBe(true);
        expect(screen.queryByText(THANKS)).toBeNull();
        expect(screen.queryByText(/Голос учтён/)).toBeNull();

        await act(async () => { d.resolve({ ok: true }); });

        expect(voteButtons()).toHaveLength(0);
        const line = screen.getByRole('status');
        expect(line.textContent).toContain('Голос учтён: «Оба хорошие».');
        expect(line.textContent).toContain(THANKS);
    });

    it('on failure keeps the vote buttons, shows an error with a retry, and the retry re-sends the same vote', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const fetchMock = vi.fn()
            .mockResolvedValueOnce({ ok: false, status: 500 })
            .mockResolvedValueOnce({ ok: true });
        vi.stubGlobal('fetch', fetchMock);
        render(<ArenaHarness initial={makeBubble()} />);

        await act(async () => { fireEvent.click(screen.getByText('Оба плохие')); });

        expect(screen.getByText('Не удалось отправить голос.')).toBeTruthy();
        expect(screen.queryByText(THANKS)).toBeNull();
        expect(voteButtons().length).toBe(4);
        expect(voteButtons().every((b) => !b.disabled)).toBe(true);

        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Повторить' })); });

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ winner: 'both_bad' });
        expect(screen.getByRole('status').textContent).toContain('Голос учтён: «Оба плохие».');
    });

    it('sends one vote for rapid clicks on different buttons', async () => {
        const d = deferred();
        const fetchMock = vi.fn(() => d.promise);
        vi.stubGlobal('fetch', fetchMock);
        render(<ArenaHarness initial={makeBubble()} />);

        const left = screen.getByText(/Левый/).closest('button');
        const tie = screen.getByText('Оба хорошие').closest('button');
        fireEvent.click(left);
        fireEvent.click(left);
        fireEvent.click(tie);
        await act(async () => { d.resolve({ ok: true }); });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ winner: 'a' });
        expect(screen.getByRole('status').textContent).toContain('Голос учтён: «Левый ответ лучше».');
    });

    it('shows a vote restored from the server as counted, without the thanks', () => {
        const bubble = makeBubble();
        bubble.arenaData.voted = true;
        bubble.arenaData.winner = 'b';
        render(<ArenaHarness initial={bubble} />);

        expect(screen.getByText(/Голос учтён: «Правый ответ лучше»\./)).toBeTruthy();
        expect(screen.queryByText(THANKS)).toBeNull();
    });
});
