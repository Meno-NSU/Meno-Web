import { describe, it, expect, beforeEach, vi } from 'vitest';

import { ensureGuestSession, fetchConversation, fetchConversations, fetchModels, getGuestToken, recordArenaTurn, saveSourceMarks, sendChatMessage, setAuthToken, setGuestToken } from './api.js';

beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('saveSourceMarks', () => {
    it('sends only the answer reference and indices, checking the server confirmation', async () => {
        setGuestToken('guest');
        const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ indices: [2] }) });
        vi.stubGlobal('fetch', request);
        await expect(saveSourceMarks('chat', 'run', [2])).resolves.toEqual([2]);
        const [path, options] = request.mock.calls[0];
        expect(path).toBe('/v1/feedback/sources');
        expect(options.method).toBe('PUT');
        expect(options.headers['X-Guest-Token']).toBe('guest');
        expect(JSON.parse(options.body)).toEqual({ session_id: 'chat', completion_id: 'run', indices: [2] });
        await expect(saveSourceMarks('chat', 'run', [])).rejects.toThrow(/not confirmed/);
    });
});

describe('guest token storage', () => {
    it('round-trips the guest token via localStorage', () => {
        setGuestToken('gt-1');
        expect(getGuestToken()).toBe('gt-1');
        setGuestToken(null);
        expect(getGuestToken()).toBeNull();
    });
});

describe('ensureGuestSession', () => {
    it('mints and caches a token when none exists, and is a no-op afterwards', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ guest_session_id: 'gs', guest_token: 'gt', expires_at: 'z' }),
        });
        vi.stubGlobal('fetch', fetchMock);

        const token = await ensureGuestSession();
        expect(token).toBe('gt');
        expect(getGuestToken()).toBe('gt');
        expect(fetchMock).toHaveBeenCalledTimes(1);

        await ensureGuestSession(); // token already cached → no second request
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

describe('request auth headers', () => {
    it('sends X-Guest-Token for a guest with no JWT', async () => {
        setGuestToken('gt');
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
        vi.stubGlobal('fetch', fetchMock);

        await fetchModels();
        const opts = fetchMock.mock.calls[0][1] || {};
        expect(opts.headers?.['X-Guest-Token']).toBe('gt');
        expect(opts.headers?.Authorization).toBeUndefined();
    });

    it('prefers the JWT and omits the guest token when signed in', async () => {
        setAuthToken('jwt');
        setGuestToken('gt');
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
        vi.stubGlobal('fetch', fetchMock);

        await fetchModels();
        const opts = fetchMock.mock.calls[0][1] || {};
        expect(opts.headers?.['X-Auth-Token']).toBe('jwt');
        expect(opts.headers?.['X-Guest-Token']).toBeUndefined();
    });

    it('never sets Authorization — the edge gate owns that header', async () => {
        // The public edge gates the site with HTTP Basic Auth on Authorization. Setting it
        // here would replace the browser's gate credentials and trigger a 401 prompt storm.
        setAuthToken('jwt');
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
        vi.stubGlobal('fetch', fetchMock);

        await fetchModels();
        const opts = fetchMock.mock.calls[0][1] || {};
        expect(opts.headers?.Authorization).toBeUndefined();
    });
});

describe('arena chat requests', () => {
    it('marks the request so the backend does not persist each side separately', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ id: 'c1', choices: [{ message: { content: 'a' } }], sources: [] }),
        });
        vi.stubGlobal('fetch', fetchMock);

        await sendChatMessage({ messages: [], modelId: 'm', knowledgeBaseId: 'kb', sessionId: 's', arena: true });

        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.arena).toBe(true);
    });

    it('omits the flag for an ordinary chat request', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ id: 'c1', choices: [{ message: { content: 'a' } }], sources: [] }),
        });
        vi.stubGlobal('fetch', fetchMock);

        await sendChatMessage({ messages: [], modelId: 'm', knowledgeBaseId: 'kb', sessionId: 's' });

        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.arena).toBeUndefined();
    });
});

describe('recordArenaTurn', () => {
    it('posts the finished comparison with both sides', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok' }) });
        vi.stubGlobal('fetch', fetchMock);

        await recordArenaTurn({
            sessionId: 'c1',
            question: 'Вопрос?',
            turnIndex: 0,
            sides: [
                { key: 'a', model: 'qwen', knowledgeBaseId: 'kb1', content: 'A', sources: [{ title: 'Doc A', link: 'https://x/a' }] },
                { key: 'b', model: 'llama', knowledgeBaseId: 'kb1', content: 'B', sources: [] },
            ],
        });

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toContain('/v1/arena/turn');
        const body = JSON.parse(options.body);
        expect(body.session_id).toBe('c1');
        expect(body.turn_index).toBe(0);
        expect(body.sides.map((s) => s.key)).toEqual(['a', 'b']);
        expect(body.sides[0].knowledge_base_id).toBe('kb1');
        // The two fields that actually carry the comparison, plus the sources shown
        // for the winning side — all three must reach the wire, not just the ids.
        expect(body.sides[0].model).toBe('qwen');
        expect(body.sides[0].content).toBe('A');
        expect(body.sides[0].sources).toEqual([{ title: 'Doc A', link: 'https://x/a' }]);
        expect(body.sides[1].model).toBe('llama');
        expect(body.sides[1].content).toBe('B');
    });
});

describe('conversation history', () => {
    it('lists the caller\'s conversations', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ conversations: [{ id: 'c1', updated_at: 'z', preview: 'Вопрос?' }] }),
        });
        vi.stubGlobal('fetch', fetchMock);

        const list = await fetchConversations();

        expect(fetchMock.mock.calls[0][0]).toContain('/v1/conversations');
        expect(list).toEqual([{ id: 'c1', updated_at: 'z', preview: 'Вопрос?' }]);
    });

    it('returns an empty list (not null) for a successful response with no conversations', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
        expect(await fetchConversations()).toEqual([]);
    });

    // A genuinely empty history and a failed load must be distinguishable: [] means
    // "nothing to show", null means "we don't know, don't claim otherwise".
    it('returns null (not []) when the response is not ok', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));
        expect(await fetchConversations()).toBeNull();
    });

    it('returns null (not []) when the request throws', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
        expect(await fetchConversations()).toBeNull();
    });

    it('fetches one conversation', async () => {
        const body = { id: 'c1', survey: null, turns: [{ kind: 'user', content: 'q', created_at: 'x' }] };
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => body });
        vi.stubGlobal('fetch', fetchMock);

        const got = await fetchConversation('c1');

        expect(fetchMock.mock.calls[0][0]).toContain('/v1/conversations/c1');
        expect(got).toEqual(body);
    });

    it('returns null for a conversation that is gone or not ours', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
        expect(await fetchConversation('nope')).toBeNull();
    });

    it('fetchConversation also returns null on a network failure', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
        expect(await fetchConversation('c1')).toBeNull();
    });
});

describe('stream errors', () => {
    const sseBody = (blocks, { readError } = {}) => {
        const bytes = new TextEncoder().encode(blocks.join(''));
        let sent = false;
        return {
            getReader: () => ({
                read: async () => {
                    if (sent) {
                        if (readError) throw readError;
                        return { done: true, value: undefined };
                    }
                    sent = true;
                    return { done: false, value: bytes };
                },
                cancel: async () => {},
                releaseLock: () => {},
            }),
        };
    };

    it('keeps the backend error code of an error sent inside the stream', async () => {
        const error = { message: 'Model unreachable', type: 'server_error', code: 'model_unreachable', stage: 'prepare' };
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            body: sseBody([
                `event: stage\ndata: ${JSON.stringify({ stage: 'prepare', status: 'failed' })}\n\n`,
                `event: error\ndata: ${JSON.stringify(error)}\n\n`,
                `data: ${JSON.stringify({ id: 'c1', choices: [{ index: 0, delta: {}, finish_reason: 'error' }], error })}\n\n`,
                'data: [DONE]\n\n',
            ]),
        });
        vi.stubGlobal('fetch', fetchMock);

        await expect(
            sendChatMessage({ messages: [], modelId: 'm', knowledgeBaseId: 'kb', sessionId: 's', stream: true, onEvent: () => {} }),
        ).rejects.toMatchObject({ code: 'model_unreachable' });
    });

    const answerDelta = 'data: {"id":"c1","choices":[{"delta":{"content":"Часть ответа"}}]}\n\n';
    const finish = (reason) => `data: {"choices":[{"delta":{},"finish_reason":"${reason}"}]}\n\n`;
    const chat = (onEvent = vi.fn()) => sendChatMessage({ messages: [], modelId: 'm', stream: true, onEvent });

    it('handles a named SSE error even when the duplicate content event never arrives', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: true,
            body: sseBody(['event: error\ndata: {"code":"transient_timeout","message":"deadline","stage":"generation"}\n\n']),
        }));
        await expect(chat()).rejects.toMatchObject({ code: 'transient_timeout', stage: 'generation' });
    });

    it('reports premature EOF after forwarding the received prefix', async () => {
        const onEvent = vi.fn();
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body: sseBody([answerDelta]) }));
        await expect(chat(onEvent)).rejects.toMatchObject({ code: 'stream_interrupted' });
        expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'content', fullContent: 'Часть ответа' }));
    });

    it('retains a confirmed complete answer if the transport drops after the stop frame', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: true,
            body: sseBody([answerDelta, finish('stop')], { readError: new TypeError('network interrupted') }),
        }));
        await expect(chat()).resolves.toMatchObject({ content: 'Часть ответа', completionId: 'c1' });
    });

    it('reports a model length limit while forwarding the text received before it', async () => {
        const onEvent = vi.fn();
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: true,
            body: sseBody([answerDelta, finish('length'), 'data: [DONE]\n\n']),
        }));
        await expect(chat(onEvent)).rejects.toMatchObject({ code: 'generation_truncated' });
        expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'content', fullContent: 'Часть ответа' }));
    });

    it('cleans wait timers after an SSE error before the first token', async () => {
        vi.useFakeTimers();
        try {
            const onEvent = vi.fn();
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
                ok: true, body: sseBody(['event: error\ndata: {"code":"transient_network","message":"lost"}\n\n']),
            }));
            await expect(chat(onEvent)).rejects.toMatchObject({ code: 'transient_network' });
            vi.advanceTimersByTime(121_000);
            expect(onEvent).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});
