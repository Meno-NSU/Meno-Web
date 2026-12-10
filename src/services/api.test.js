import { describe, it, expect, beforeEach, vi } from 'vitest';

import { ensureGuestSession, fetchConversation, fetchConversations, fetchModels, getGuestToken, recordArenaTurn, sendChatMessage, setAuthToken, setGuestToken } from './api.js';
import { buildErrorNotice, formatNotice } from './chatNotice.js';
import { setLanguage, translateOnce } from '../i18n.js';

beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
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
    const sseBody = (blocks) => {
        const bytes = new TextEncoder().encode(blocks.join(''));
        let sent = false;
        return {
            getReader: () => ({
                read: async () => {
                    if (sent) return { done: true, value: undefined };
                    sent = true;
                    return { done: false, value: bytes };
                },
                cancel: async () => {},
                releaseLock: () => {},
            }),
        };
    };

    const send = (options = {}) => sendChatMessage({ messages: [], modelId: 'm', stream: true, ...options });

    it('passes the signed arena participant from the answer stream to the stored round', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, body: sseBody([
            'data: {"id":"c1","choices":[{"delta":{"content":"A"}}]}\n\n',
            'data: {"id":"c1","choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
            'event: arena_participant\ndata: {"receipt":"signed-participant"}\n\n',
            'data: [DONE]\n\n',
        ]) }).mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok' }) });
        vi.stubGlobal('fetch', fetchMock);

        const answer = await send({ arena: true });
        expect(answer).toMatchObject({ content: 'A', participantReceipt: 'signed-participant' });
        await recordArenaTurn({ sessionId: 's', question: 'q', turnIndex: 0, sides: [
            { key: 'a', model: 'm', content: answer.content, participantReceipt: answer.participantReceipt },
            { key: 'b', model: 'other', content: 'B' },
        ] });
        expect(JSON.parse(fetchMock.mock.calls[1][1].body).sides[0].participant_receipt).toBe('signed-participant');
    });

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

    it.each([
        ['named SSE error', 'event: error\ndata: {"code":"transient_upstream_5xx","stage":"generation","retry_id":"c1"}\n\n'],
        ['legacy SSE error', 'data: {"error":{"code":"transient_upstream_5xx"},"choices":[{"finish_reason":"error"}]}\n\n'],
    ])('shows stand unavailability for a %s', async (_, event) => {
        vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => ({
            ok: true, body: sseBody([event, 'data: [DONE]\n\n']),
        })));
        await expect(send()).rejects.toMatchObject({ code: 'transient_upstream_5xx' });
        await expect(send().catch(buildErrorNotice)).resolves.toMatchObject({ key: 'standUnavailable' });
    });

    it('keeps retry and stage metadata when the named SSE error arrives alone', async () => {
        const error = { message: 'Stand unavailable', code: 'service_unavailable', stage: 'prepare',
                        retry_id: 'c1', retryable: true };
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body: sseBody([
            `event: error\ndata: ${JSON.stringify(error)}\n\n`,
        ]) }));
        await expect(send()).rejects.toMatchObject({ code: 'service_unavailable', stage: 'prepare',
                                                   retryId: 'c1', retryable: true });
    });

    it('distinguishes an HTTP 502 from an interrupted successful response', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, text: async () => 'Bad gateway' }));
        await expect(send().catch(buildErrorNotice)).resolves.toMatchObject({ key: 'standUnavailable' });
    });

    it.each([
        [502, 'Bad gateway', 'The selected service is temporarily unavailable. Please try again later.'],
        [200, 'event: error\ndata: {"code":"service_unavailable"}\n\n',
            'The selected service is temporarily unavailable. Please try again later.'],
        [200, 'data: {"choices":[{"delta":{"content":"Partial answer"}}]}\n\n',
            'The response did not finish. Please try again.'],
    ])('renders the English notice for a failed HTTP/SSE response', async (status, body, copy) => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status })));
        setLanguage('en');
        try {
            const notice = await send().catch(buildErrorNotice);
            expect(formatNotice(translateOnce, notice)).toBe(copy);
        } finally {
            setLanguage('ru');
        }
    });

    it('reports premature EOF and leaves content events that already arrived intact', async () => {
        const onEvent = vi.fn();
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body: sseBody([
            'data: {"choices":[{"delta":{"content":"Часть ответа"},"finish_reason":null}]}\n\n',
        ]) }));
        await expect(send({ onEvent }).catch(buildErrorNotice)).resolves.toMatchObject({ key: 'streamInterrupted' });
        expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'content', fullContent: 'Часть ответа' }));
    });

    it.each([
        ['[DONE]', 'data: [DONE]\n\n'],
        ['unframed final [DONE]', 'data: [DONE]'],
        ['finish_reason without [DONE]', 'data: {"choices":[{"finish_reason":"stop"}]}\n\n'],
    ])('accepts a normal completion using %s', async (_, completion) => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body: sseBody([
            'data: {"id":"c1","choices":[{"delta":{"content":"Готово"}}]}\n\n', completion,
        ]) }));
        await expect(send()).resolves.toMatchObject({ content: 'Готово', completionId: 'c1' });
    });

    it.each([
        ['data: [DONE]\n\n', false],
        ['event: error\ndata: {"code":"service_unavailable"}\n\n', true],
    ])('leaves the response open for server-side persistence after a terminal event', async (event, failed) => {
        const cancel = vi.fn();
        let controller;
        const body = new ReadableStream({
            start(stream) {
                controller = stream;
                stream.enqueue(new TextEncoder().encode(event));
            },
            cancel,
        });
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, body }));
        try {
            if (failed) {
                await expect(send()).rejects.toMatchObject({ code: 'service_unavailable' });
            } else {
                await expect(send()).resolves.toMatchObject({ content: '' });
            }
            expect(cancel).not.toHaveBeenCalled();
            expect(body.locked).toBe(false);
        } finally {
            if (!cancel.mock.calls.length) controller.close();
        }
    });

    it('uses a neutral connection notice for fetch and reader errors', async () => {
        const connectionError = new TypeError('Failed to read response');
        const reader = { read: vi.fn().mockRejectedValue(connectionError), cancel: vi.fn().mockResolvedValue(),
                         releaseLock: vi.fn() };
        vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(connectionError)
            .mockResolvedValueOnce({ ok: true, body: { getReader: () => reader } }));
        await expect(send().catch(buildErrorNotice)).resolves.toMatchObject({ key: 'requestDeliveryFailed' });
        await expect(send().catch(buildErrorNotice)).resolves.toMatchObject({ key: 'requestDeliveryFailed' });
        expect(reader.releaseLock).toHaveBeenCalledOnce();
    });
});
