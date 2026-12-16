import { apiLogger } from './logger';
import { createWaitTimers, RESPONSE_TIMEOUT_MS, SLOW_WARNING_MS } from './chatWaitState.js';

// All API calls use relative URLs (e.g. /v1/models).
// In dev mode Vite proxies /v1/* to the backend.
// In production server.js proxies /v1/* to the backend.
const API_BASE_URL = '';

// --- Auth token (stored by authStore; read here so every request is authenticated) ---
export const AUTH_TOKEN_KEY = 'meno.authToken';

export function getAuthToken() {
    try {
        return localStorage.getItem(AUTH_TOKEN_KEY);
    } catch {
        return null;
    }
}

export function setAuthToken(token) {
    try {
        if (token) {
            localStorage.setItem(AUTH_TOKEN_KEY, token);
        } else {
            localStorage.removeItem(AUTH_TOKEN_KEY);
        }
    } catch {
        /* localStorage unavailable (private mode etc.) — auth simply won't persist */
    }
}

// --- Guest token (anonymous browser identity; sent as X-Guest-Token when not signed in) ---
export const GUEST_TOKEN_KEY = 'meno.guestToken';

export function getGuestToken() {
    try {
        return localStorage.getItem(GUEST_TOKEN_KEY);
    } catch {
        return null;
    }
}

export function setGuestToken(token) {
    try {
        if (token) {
            localStorage.setItem(GUEST_TOKEN_KEY, token);
        } else {
            localStorage.removeItem(GUEST_TOKEN_KEY);
        }
    } catch {
        /* localStorage unavailable — guest identity simply won't persist */
    }
}

// Mint a guest session once and cache its secret token locally. Idempotent: a
// no-op when a token already exists. Returns the token, or null on failure.
export async function ensureGuestSession() {
    const existing = getGuestToken();
    if (existing) return existing;
    try {
        const res = await fetch(`${API_BASE_URL}/v1/guest/session`, { method: 'POST' });
        if (!res.ok) return null;
        const data = await res.json();
        if (data?.guest_token) {
            setGuestToken(data.guest_token);
            return data.guest_token;
        }
        return null;
    } catch {
        return null;
    }
}

const generateRequestId = () => Math.random().toString(36).substring(2, 10);

// Parse a FastAPI-style error body ({"detail": ...} or {"error": {"message": ...}})
// into an Error carrying the human message and HTTP status.
async function buildError(res, fallback) {
    let message = fallback;
    try {
        const data = await res.json();
        message = data?.detail || data?.error?.message || fallback;
    } catch {
        /* non-JSON body */
    }
    const err = new Error(message);
    err.httpStatus = res.status;
    return err;
}

function splitSseBuffer(buffer) {
    const normalized = buffer.replace(/\r\n/g, '\n');
    const events = normalized.split('\n\n');
    return {
        completeEvents: events.slice(0, -1),
        remainder: events.at(-1) || '',
    };
}

function parseSseEventBlock(block) {
    const dataLines = [];
    let eventType = null;

    for (const line of block.split('\n')) {
        if (line.startsWith('event:')) {
            eventType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
        }
    }

    if (dataLines.length === 0) {
        return null;
    }

    const payload = dataLines.join('\n');
    if (payload === '[DONE]') {
        return { done: true };
    }

    try {
        return {
            done: false,
            eventType,
            data: JSON.parse(payload),
        };
    } catch (error) {
        apiLogger.warn('Ignoring malformed SSE payload', {
            error: error instanceof Error ? error.message : String(error),
            payloadPreview: payload.slice(0, 200),
        });
        return null;
    }
}

async function fetchWithLogging(url, options = {}) {
    const requestId = generateRequestId();
    const method = options.method || 'GET';
    const startTime = performance.now();

    // Signed-in requests carry the JWT; guests carry their X-Guest-Token. The
    // backend treats both as optional, and only one is ever needed at a time.
    //
    // The JWT deliberately rides in X-Auth-Token, NOT `Authorization: Bearer`: the public
    // edge gates the whole site with HTTP Basic Auth, which lives in Authorization. A
    // header set here replaces the browser's gate credentials, so nginx answers 401 with
    // WWW-Authenticate and the browser pops its native sign-in dialog on every request.
    const token = getAuthToken();
    const guestToken = getGuestToken();
    let authedOptions = options;
    if (token) {
        authedOptions = { ...options, headers: { ...(options.headers || {}), 'X-Auth-Token': token } };
    } else if (guestToken) {
        authedOptions = { ...options, headers: { ...(options.headers || {}), 'X-Guest-Token': guestToken } };
    }

    // Never log request bodies or headers: they can carry email, password,
    // message text, or the bearer token. Log only the safe request line.
    apiLogger.info(`--> [${requestId}] ${method} ${url}`);

    try {
        // Here we track network errors. A TypeError implies CORS failure or server unreachable.
        const res = await fetch(url, authedOptions);
        const duration = Math.round(performance.now() - startTime);

        if (!res.ok) {
            apiLogger.error(`<-- [${requestId}] ${method} ${url} - HTTP ${res.status} ${res.statusText} (${duration}ms)`);
            return res; // let caller handle bad responses
        }

        apiLogger.info(`<-- [${requestId}] ${method} ${url} - HTTP ${res.status} OK (${duration}ms)`);
        return res;
    } catch (error) {
        const duration = Math.round(performance.now() - startTime);
        // The caller distinguishes a deliberate stop from a deadline.
        if (options.signal?.aborted && error?.name === 'AbortError') throw error;
        apiLogger.error(`<-- [${requestId}] ${method} ${url} - NETWORK/FETCH ERROR (${duration}ms)`, error);

        // Detailed error breakdown
        if (error instanceof TypeError && error.message === 'Failed to fetch') {
            apiLogger.error(`[${requestId}] This "Failed to fetch" usually indicates: 1) Backend is not running/unreachable, or 2) CORS error (missing Access-Control-Allow-Origin on backend).`);
        }

        throw error;
    }
}

export async function fetchModels() {
    apiLogger.debug('fetchModels called');
    try {
        const res = await fetchWithLogging(`${API_BASE_URL}/v1/models`);
        if (!res.ok) {
            const errorText = await res.text();
            apiLogger.error(`fetchModels failed with HTTP ${res.status}`, { response: errorText });
            throw new Error(`Failed to fetch models: HTTP ${res.status}`);
        }
        const data = await res.json();
        return {
            models: data.data || [],
            coreModelId: data.core_model_id ?? null,
        };
    } catch (error) {
        apiLogger.error('Error fetching models in API client:', error);
        return { models: [], coreModelId: null }; // No fallback — let UI show "no models" state
    }
}

export async function refreshModels({ signal } = {}) {
    apiLogger.debug('refreshModels called (force refresh)');
    try {
        const res = await fetchWithLogging(`${API_BASE_URL}/v1/models/refresh`, { method: 'POST', signal });
        if (!res.ok) {
            if (signal) return { models: [], coreModelId: null };
            apiLogger.warn('refreshModels failed, falling back to fetchModels');
            return fetchModels();
        }
        const data = await res.json();
        return {
            models: data.data || [],
            coreModelId: data.core_model_id ?? null,
        };
    } catch (error) {
        if (signal) return { models: [], coreModelId: null };
        apiLogger.error('Error in refreshModels:', error);
        return fetchModels();
    }
}

export async function fetchKnowledgeBases() {
    apiLogger.debug('fetchKnowledgeBases called');
    try {
        const res = await fetchWithLogging(`${API_BASE_URL}/v1/knowledge-bases`);
        if (!res.ok) {
            const errorText = await res.text();
            apiLogger.error(`fetchKnowledgeBases failed with HTTP ${res.status}`, { response: errorText });
            throw new Error(`Failed to fetch KBs: HTTP ${res.status}`);
        }
        const data = await res.json();
        return data.data || [];
    } catch (error) {
        apiLogger.error('Error fetching KBs in API client:', error);
        return []; // No fallback — let UI show actual state
    }
}

export async function clearChatHistory(chatId) {
    apiLogger.debug('clearChatHistory called', { chatId });
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/chat/completions/clear_history`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ chat_id: chatId }),
    });

    if (!res.ok) {
        const errorText = await res.text();
        apiLogger.error(`clearChatHistory failed with HTTP ${res.status}`, { response: errorText });
        throw new Error(errorText || 'Failed to clear chat history');
    }

    return res.json();
}

// A signed-in user's conversation list — the only source of chats for that identity (see the
// sign-in effect in App.jsx). Must distinguish "could not load" from "genuinely no
// conversations": returns null on any failure (a non-ok response, or the fetch itself
// throwing — backend unreachable, CORS, etc.) and only [] for a successful response that
// lists none. The caller holds that distinction as a failure flag so the UI can say "could not
// load" instead of silently claiming an empty history — collapsing the two back into [] here
// would make that impossible.
export async function fetchConversations() {
    // The caller's conversations, newest first. Identity comes from the auth header, so a guest
    // and a signed-in user see different lists from the same call.
    try {
        const res = await fetchWithLogging(`${API_BASE_URL}/v1/conversations`);
        if (!res.ok) return null;
        const data = await res.json();
        return data?.conversations || [];
    } catch (error) {
        apiLogger.error('Error fetching conversations in API client:', error);
        return null;
    }
}

export async function fetchConversation(conversationId) {
    // Full renderable state for one conversation: turns, per-answer feedback, survey answer.
    // Returns null when it is gone or belongs to somebody else — the backend answers 404 for
    // both, deliberately, so the caller cannot tell them apart. A network failure reads the
    // same as "gone" here too: unlike fetchConversations' list, a single already-known
    // conversation has no separate "temporarily unreachable" UI state worth holding open for.
    try {
        const res = await fetchWithLogging(`${API_BASE_URL}/v1/conversations/${encodeURIComponent(conversationId)}`);
        if (!res.ok) return null;
        return await res.json();
    } catch (error) {
        apiLogger.error('Error fetching conversation in API client:', error);
        return null;
    }
}

// --- Auth (S3) ---

export async function register({ email, password, nickname }) {
    apiLogger.debug('register called', { email });
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, nickname: nickname || null }),
    });
    if (!res.ok) throw await buildError(res, 'Registration failed');
    return res.json(); // { token, user }
}

export async function login({ email, password }) {
    apiLogger.debug('login called', { email });
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
    });
    if (!res.ok) throw await buildError(res, 'Invalid email or password');
    return res.json(); // { token, user }
}

export async function fetchMe() {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/auth/me`);
    if (!res.ok) throw await buildError(res, 'Not authenticated');
    return (await res.json()).user;
}

export async function updateNickname(nickname) {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/auth/me`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname }),
    });
    if (!res.ok) throw await buildError(res, 'Failed to update nickname');
    return (await res.json()).user;
}

// --- Privacy & legal (Stage 2b) ---

function mapPrivacySettings(data) {
    return {
        serviceAndHistory: !!data.service_and_history,
        menoImprovement: !!data.meno_improvement,
    };
}

function mapLegalDocument(doc) {
    const mapped = {
        kind: doc.kind,
        version: doc.version,
        url: doc.url,
        sha256: doc.sha256,
        effectiveAt: doc.effective_at ?? null,
    };
    // The list endpoint omits content; the single-document endpoint includes it.
    if (doc.content !== undefined) {
        mapped.content = doc.content;
    }
    return mapped;
}

// Current consent state for the subject the request authenticates as (JWT or
// X-Guest-Token, injected by fetchWithLogging). A subject with no consent
// events reads back { serviceAndHistory: false, menoImprovement: false }.
export async function getPrivacySettings() {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/privacy/settings`);
    if (!res.ok) throw await buildError(res, 'Failed to read privacy settings');
    return mapPrivacySettings(await res.json());
}

// Record a consent change. `documentVersion` must match the current consent
// document (409 otherwise); `serviceAndHistory:false` is refused by the backend
// (400 — revoking requires deletion). Returns the new state.
export async function patchPrivacySettings({ documentVersion, serviceAndHistory, menoImprovement, source }) {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/privacy/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            document_version: documentVersion,
            service_and_history: serviceAndHistory,
            meno_improvement: menoImprovement,
            source,
        }),
    });
    if (!res.ok) throw await buildError(res, 'Failed to update privacy settings');
    return mapPrivacySettings(await res.json());
}

// Right to erasure: delete all of the caller's data (and, for a registered user, the
// account). After this the JWT / guest token no longer resolves — the caller resets
// local state and mints a fresh guest identity.
export async function deleteMyData() {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/privacy/data`, { method: 'DELETE' });
    if (!res.ok) throw await buildError(res, 'Failed to delete data');
    return res.json();
}

// Erase the server-side history but KEEP the account — deliberately separate from
// deleteMyData, which also drops the account / guest identity. The identity survives,
// so the caller stays signed in and only its chat list resets.
export async function deleteServerHistory() {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/conversations`, { method: 'DELETE' });
    if (!res.ok) throw await buildError(res, 'Failed to delete server history');
    return res.json();
}

// A single published legal document (with markdown `content`). `kind` is the
// backend key: personal_data_consent | privacy_policy | terms_of_use.
export async function getLegalDocument(kind) {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/legal/documents/${encodeURIComponent(kind)}`);
    if (!res.ok) throw await buildError(res, 'Failed to load document');
    return mapLegalDocument(await res.json());
}

// Metadata for all legal documents (no content) — used to read the current
// consent-document version for the consent PATCH without hardcoding it.
export async function getLegalDocuments() {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/legal/documents`);
    if (!res.ok) throw await buildError(res, 'Failed to load documents');
    const data = await res.json();
    return (data.documents || []).map(mapLegalDocument);
}

// --- Feedback (S2) ---

export async function saveSourceMarks(sessionId, completionId, indices) {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/feedback/sources`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, completion_id: completionId, indices }),
        signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw await buildError(res, 'Failed to save source feedback');
    const saved = await res.json();
    if (!Array.isArray(saved.indices) || saved.indices.length !== indices.length ||
        indices.some((index, n) => saved.indices[n] !== index)) throw new Error('Source feedback not confirmed');
    return saved.indices;
}

// `signal` lets services/feedbackSync.js give up on a hung save and abort what is queued on sign-out or deletion.
export async function submitFeedback({ completionId, sessionId, value, comment = null, signal }) {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completion_id: completionId, session_id: sessionId, value, comment }),
        signal,
    });
    if (!res.ok) throw await buildError(res, 'Failed to submit feedback');
    return res.json();
}

export async function clearFeedback({ completionId, sessionId, signal }) {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/feedback/clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completion_id: completionId, session_id: sessionId }),
        signal,
    });
    if (!res.ok) throw await buildError(res, 'Failed to clear feedback');
    return res.json();
}

export async function submitSurvey({ sessionId, answer }) {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/feedback/survey`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, answer }),
    });
    if (!res.ok) throw await buildError(res, 'Failed to submit survey');
    return res.json();
}

// Arena votes go through the API client so the Bearer token rides along —
// signed-in votes are attributed to the user (and count on the contributors
// leaderboard). A raw fetch here silently dropped the attribution.
export async function submitArenaVote(payload) {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/arena/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    if (!res.ok) throw await buildError(res, `Vote POST ${res.status}`);
}

// This is a small metadata write (the answers are already fully generated and on
// screen) — not a generation, so it gets nowhere near CHAT_FIRST_TOKEN_TIMEOUT_MS's
// 120s. But it isn't unbounded either: the caller awaits it before isGenerating
// clears, and the arena flow never registers an entry in abortControllersRef, so
// a hang here would leave the user staring at a Stop button that does nothing.
// 10s is generous for a single-row DB write even under load, while still bounding
// the wait to something far shorter than a generation timeout.
const RECORD_ARENA_TURN_TIMEOUT_MS = 10_000;

// Posted once when both arena sides have finished, not when the user votes — so an unvoted
// comparison is stored too. The vote endpoint later sets the winner on this turn.
export async function recordArenaTurn({ sessionId, question, turnIndex, sides }) {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/arena/turn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            session_id: sessionId,
            question,
            turn_index: turnIndex,
            sides: sides.map((side) => ({
                key: side.key,
                model: side.model,
                knowledge_base_id: side.knowledgeBaseId,
                participant_receipt: side.participantReceipt,
                content: side.content,
                sources: side.sources || [],
            })),
        }),
        signal: AbortSignal.timeout(RECORD_ARENA_TURN_TIMEOUT_MS),
    });
    if (!res.ok) throw await buildError(res, `Arena turn POST ${res.status}`);
}

// --- Contributor leaderboard (S3b) — SEALED, no caller ---
// Kept for a possible future, but nothing reaches it: the tab is gone from Leaderboard.jsx
// and the backend does not mount /v1/leaderboard. Showing nicknames and per-user activity
// to every visitor is распространение, which needs its own art. 10.1 152-ФЗ consent — the
// published Consent says outright that distribution is not included.

export async function fetchContributorLeaderboard() {
    const res = await fetchWithLogging(`${API_BASE_URL}/v1/leaderboard`);
    if (!res.ok) throw await buildError(res, 'Failed to fetch leaderboard');
    return (await res.json()).data || [];
}

// First-token timeout: if the backend hasn't produced the FIRST content
// chunk within this many ms we assume the upstream is stuck and abort.
// Once streaming has started we don't enforce the cap further — long
// answers are fine, mid-stream silence is the symptom we're worried about.
export const CHAT_FIRST_TOKEN_TIMEOUT_MS = RESPONSE_TIMEOUT_MS; // 120s hard abort
export const CHAT_SLOW_WARNING_MS = SLOW_WARNING_MS; // 40s soft notice

export class ChatTimeoutError extends Error {
    constructor(modelId) {
        super(`Chat timeout after ${CHAT_FIRST_TOKEN_TIMEOUT_MS}ms (model=${modelId || 'unknown'})`);
        this.name = 'ChatTimeoutError';
        this.code = 'chat_timeout';
    }
}

export class ChatAbortedError extends Error {
    constructor(modelId) {
        super(`Chat aborted by user (model=${modelId || 'unknown'})`);
        this.name = 'ChatAbortedError';
        this.code = 'user_stopped';
    }
}

// Classify an abort of the streaming request. The internal aborter fires from
// exactly two sources: the 120s timeout (timeoutFired) or the external signal
// (the user's "Stop waiting"). A non-abort error passes through untouched.
export function abortErrorFor({ timeoutFired, error, modelId }) {
    if (timeoutFired) return new ChatTimeoutError(modelId);
    if (error?.name === 'AbortError') return new ChatAbortedError(modelId);
    return error;
}

function chatError(details, fallback) {
    const error = new Error(details?.message || fallback);
    error.code = details?.code;
    error.until = details?.until;
    error.retryAfterSec = details?.retry_after_sec;
    error.activeRequests = details?.active_requests;
    error.limit = details?.limit;
    error.stage = details?.stage;
    return error;
}

export async function sendChatMessage({
    messages,
    modelId,
    knowledgeBaseId,
    sessionId,
    stream = false,
    arena = false,
    onEvent = null,
    signal = null,
}) {
    apiLogger.debug('sendChatMessage called', {
        modelId,
        knowledgeBaseId,
        sessionId,
        stream,
        messageCount: messages.length,
    });
    let waitTimers;
    let externalAbortHandler;
    let reader;
    let timeoutFired = false;
    try {
        const payload = {
            model: modelId,
            messages,
            stream,
            user: sessionId,
            knowledge_base_id: knowledgeBaseId,
            // Both arena sides share one session_id. Without this the backend persists each
            // side separately, writing the question twice and two assistant rows in a racing
            // order — history that breaks the strict user/assistant alternation it requires.
            // The finished comparison is posted once to /v1/arena/turn instead.
            ...(arena ? { arena: true } : {}),
        };

        // Wrap the fetch in a timeout that aborts if the FIRST content
        // chunk hasn't appeared in CHAT_FIRST_TOKEN_TIMEOUT_MS. Cleared
        // below the moment we see a content event in the SSE loop.
        const localAborter = new AbortController();
        externalAbortHandler = () => localAborter.abort(signal?.reason);
        if (signal) {
            if (signal.aborted) localAborter.abort(signal.reason);
            else signal.addEventListener('abort', externalAbortHandler, { once: true });
        }
        // Two-stage wait: a soft "slow" notice at 40s, then a hard abort at 120s.
        waitTimers = createWaitTimers({
            onSlowWarning: () => onEvent && onEvent({ type: 'slow_warning' }),
            onTimeout: () => {
                timeoutFired = true;
                localAborter.abort();
            },
        });
        const res = await fetchWithLogging(`${API_BASE_URL}/v1/chat/completions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Pipeline-Stages': 'true',
            },
            body: JSON.stringify(payload),
            signal: localAborter.signal,
        });

        if (!res.ok) {
            const errorData = await res.text();
            let parsed = null;
            try { parsed = JSON.parse(errorData); } catch { /* ignore */ }
            apiLogger.error(`sendChatMessage failed with HTTP ${res.status}`, { rawError: errorData });
            const err = chatError(parsed?.error, errorData || 'Failed to send message');
            err.httpStatus = res.status;
            throw err;
        }

        if (!stream) {
            const data = await res.json();
            const responseModelId = data.model || modelId;
            const content = data.choices?.[0]?.message?.content || '';

            if (onEvent && responseModelId) {
                onEvent({ type: 'model', modelId: responseModelId, raw: data });
            }
            if (onEvent && content) {
                onEvent({
                    type: 'content',
                    textChunk: content,
                    fullContent: content,
                    modelId: responseModelId,
                    raw: data,
                });
            }

            apiLogger.debug('sendChatMessage (non-stream) completed successfully');
            // `completionId` is the OpenAI response id — feedback is attached to it.
            return { content, modelId: responseModelId, completionId: data.id ?? null };
        }

        // Handle Streaming Response
        apiLogger.debug('sendChatMessage (stream) processing started');
        if (!res.body) {
            throw new Error('Streaming response body is missing');
        }

        reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let fullContent = '';
        let chunkCount = 0;
        let responseModelId = null;
        let completionId = null;
        let participantReceipt;
        let rawBuffer = '';
        let streamFinished = false;
        let finishReason = null;

        const handleParsedEvent = (eventBlock) => {
            const parsedEvent = parseSseEventBlock(eventBlock);
            if (!parsedEvent) {
                return false;
            }
            if (parsedEvent.done) {
                apiLogger.debug('sendChatMessage received data: [DONE]');
                return true;
            }

            const data = parsedEvent.data;
            if (parsedEvent.eventType === 'arena_participant') {
                participantReceipt = typeof data?.receipt === 'string' ? data.receipt : undefined;
                return false;
            }

            // The OpenAI response id (same across all chunks) — captured for feedback.
            if (data?.id && !completionId) {
                completionId = data.id;
            }

            // Handle named SSE event types (pipeline stages)
            if (parsedEvent.eventType === 'stage' && onEvent) {
                onEvent({
                    type: 'stage',
                    stage: data.stage,
                    status: data.status,
                    durationMs: data.duration_ms ?? null,
                    detail: data.detail ?? null,
                });
                return false;
            }

            if (parsedEvent.eventType === 'thinking' && onEvent) {
                onEvent({
                    type: 'thinking',
                    content: data.content,
                });
                return false;
            }

            if (parsedEvent.eventType === 'summary' && onEvent) {
                onEvent({
                    type: 'summary',
                    totalMs: data.total_ms,
                    stages: data.stages,
                });
                return false;
            }

            if (parsedEvent.eventType === 'sources' && onEvent) {
                onEvent({
                    type: 'sources',
                    sources: data.sources || [],
                });
                return false;
            }

            if (parsedEvent.eventType === 'error' || data?.error) {
                throw chatError(data?.error || data, 'The server stopped the answer');
            }

            const parsedModelId = typeof data?.model === 'string' && data.model.trim()
                ? data.model.trim()
                : null;
            if (parsedModelId && parsedModelId !== responseModelId) {
                responseModelId = parsedModelId;
                if (onEvent) {
                    onEvent({ type: 'model', modelId: responseModelId, raw: data });
                }
            }

            const choice = data.choices?.[0];
            if (choice?.finish_reason) finishReason = choice.finish_reason;
            const textChunk = choice?.delta?.content;
            if (typeof textChunk === 'string' && textChunk.length > 0) {
                fullContent += textChunk;
                chunkCount += 1;
                // First real content chunk arrived — cancel the wait timers
                // so a long answer isn't aborted (and no late slow-warning).
                waitTimers.clear();
                if (onEvent) {
                    onEvent({
                        type: 'content',
                        textChunk,
                        fullContent,
                        modelId: responseModelId || modelId,
                        raw: data,
                    });
                }
            }

            return false;
        };

        let readError = null;
        while (true) {
            let readResult;
            try {
                readResult = await reader.read();
            } catch (err) {
                readError = err;
                break;
            }
            const { done, value } = readResult;
            rawBuffer += decoder.decode(value || new Uint8Array(), { stream: !done });

            const { completeEvents, remainder } = splitSseBuffer(rawBuffer);
            rawBuffer = remainder;

            for (const eventBlock of completeEvents) {
                if (handleParsedEvent(eventBlock)) {
                    streamFinished = true;
                    break;
                }
            }

            if (streamFinished) {
                break;
            }

            if (done) {
                const trailingEvent = rawBuffer.trim();
                if (trailingEvent) {
                    streamFinished = handleParsedEvent(trailingEvent);
                }
                apiLogger.debug('sendChatMessage (stream) reached EOF', {
                    chunkCount,
                    totalLength: fullContent.length,
                });
                break;
            }
        }

        // A model's explicit stop confirms the answer even if the connection
        // drops before the optional trailing metadata and [DONE] arrive.
        if (finishReason === 'length') {
            throw chatError({ code: 'generation_truncated' }, 'The answer reached its length limit');
        }
        if ((!streamFinished && finishReason !== 'stop') || finishReason === 'error') {
            if (readError?.name === 'AbortError') throw readError;
            const error = chatError({ code: 'stream_interrupted' }, 'The answer stream ended before completion');
            if (readError) error.cause = readError;
            throw error;
        }
        if (!fullContent.trim()) {
            throw chatError({ code: 'stand_empty_answer' }, 'The server returned no answer text');
        }

        return {
            content: fullContent,
            modelId: responseModelId || modelId,
            completionId,
            ...(participantReceipt ? { participantReceipt } : {}),
        };
    } catch (error) {
        // A structured error can arrive before the stream closes. Do not
        // leave the response open after giving up on its remaining events.
        if (reader) void reader.cancel().catch(() => {});
        const classified = abortErrorFor({ timeoutFired, error, modelId });
        if (!(classified instanceof ChatAbortedError && signal?.aborted)) {
            apiLogger.error('Error in sendChatMessage:', classified);
        }
        throw classified;
    } finally {
        waitTimers?.clear();
        if (externalAbortHandler) signal?.removeEventListener('abort', externalAbortHandler);
        reader?.releaseLock();
    }
}

// Best-effort load snapshot for the overload UX. Never throws — on any failure
// it returns zeros so the caller just omits the load figure.
export async function fetchServiceStatus() {
    try {
        const res = await fetch(`${API_BASE_URL}/v1/status`);
        if (!res.ok) return { active: 0, limit: null };
        const data = await res.json();
        return { active: data.active_requests ?? 0, limit: data.limit ?? null };
    } catch {
        return { active: 0, limit: null };
    }
}
