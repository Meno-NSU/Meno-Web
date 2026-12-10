import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Copy, Check, ChevronDown, Brain, ExternalLink, Trophy, ArrowCircleLeft, ArrowCircleRight, Handshake, ThumbsDown, Stop, Loader, RotateCw, Wrench } from './icons.jsx';
import { useTranslation } from '../i18n.js';
import ChatInput from './ChatInput.jsx';
import MessageFeedback from './MessageFeedback.jsx';
import FeedbackStatus from './FeedbackStatus.jsx';
import Tooltip from './Tooltip.jsx';
import { submitArenaVote } from '../services/api.js';
import { useOneShotSend } from './useOneShotSend.js';
import { formatNotice } from '../services/chatNotice.js';
import { buildArenaHistories, arenaTurnIndex } from '../services/arenaHistory.js';
import { groupSourcesByTitle, formatSourceUrl } from '../services/sourceGrouping.js';
import { describeEntry, versionName } from '../services/versions.js';
import { describeArenaParticipant } from '../services/arenaParticipants.js';
import './ChatArea.css';
import { ReasoningBlock, LoadingPhrase } from './ReasoningBlock.jsx';
import { extractReasoning, hasReasoningBlock, endedAfterMs } from './reasoning.js';

// All inline links rendered from model output must open in a new tab —
// otherwise tapping one inside an in-progress arena round navigates the SPA
// away from the chat, kills both streams, and surfaces as
// "voting unavailable — try again". `noreferrer` keeps referrer info out
// of arbitrary third-party URLs.
const MARKDOWN_COMPONENTS = {
    // eslint-disable-next-line no-unused-vars
    a: ({ node, ...props }) => (
        <a {...props} target="_blank" rel="noopener noreferrer" />
    ),
};

// The answer itself: the same links, and a table scrolls sideways inside its own
// box — a wide table must not make the whole chat scroll sideways on a phone.
const ANSWER_COMPONENTS = {
    ...MARKDOWN_COMPONENTS,
    // eslint-disable-next-line no-unused-vars
    table: ({ node, ...props }) => (
        <div className="table-scroll"><table {...props} /></div>
    ),
};

// ── Think block parser ───────────────────────────────────────────────────────
/**
 * Splits a raw content string into an array of segments:
 *   { type: 'think', content: string, streaming?: boolean }
 *   { type: 'text',  content: string }
 *
 * During streaming, an unclosed <think> tag produces a segment with
 * streaming=true so the UI can render it as an open, live thinking block.
 */
function parseThinkBlocks(raw, thinkTime, isStreaming = false) {
    const segments = [];
    const regex = /<think>([\s\S]*?)<\/think>/gi;
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(raw)) !== null) {
        if (match.index > lastIndex) {
            const before = raw.slice(lastIndex, match.index).trim();
            if (before) segments.push({ type: 'text', content: before });
        }
        segments.push({ type: 'think', content: match[1].trim(), thinkTime, streaming: false });
        lastIndex = regex.lastIndex;
    }
    // Handle remaining content after last closed </think>
    const remainder = raw.slice(lastIndex);
    if (remainder) {
        // Check for an unclosed <think> tag (streaming in progress)
        const openIdx = remainder.indexOf('<think>');
        if (openIdx !== -1) {
            const before = remainder.slice(0, openIdx).trim();
            if (before) segments.push({ type: 'text', content: before });
            const thinkContent = remainder.slice(openIdx + 7); // after '<think>'
            segments.push({ type: 'think', content: thinkContent.trim(), thinkTime: null, streaming: isStreaming });
        } else {
            const trimmed = remainder.trim();
            if (trimmed) segments.push({ type: 'text', content: trimmed });
        }
    }
    return segments;
}

function ThinkBlock({ content, thinkTime, streaming }) {
    const [manualToggle, setManualToggle] = useState(null);
    const { t } = useTranslation();

    // Auto-open while streaming, auto-collapse when done; user can override
    const isOpen = manualToggle !== null ? manualToggle : streaming;

    const label = streaming
        ? t('thinking')
        : (thinkTime && thinkTime > 0
            ? t('thoughtFor').replace('{time}', thinkTime)
            : t('thinking'));

    return (
        <div className={`think-block ${isOpen ? 'open' : ''}`}>
            <button className="think-summary" onClick={() => setManualToggle(prev => prev !== null ? !prev : !isOpen)}>
                <Brain size={14} className="think-icon" />
                <span>{label}</span>
                <ChevronDown size={14} className="think-chevron" />
            </button>
            {isOpen && (
                <div className="think-content">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                        {content}
                    </ReactMarkdown>
                </div>
            )}
        </div>
    );
}

// ── Main ChatArea ────────────────────────────────────────────────────────────
export default function ChatArea({ messages: rawMessages, isGenerating, onSendMessage, onRetry, onStop, kbs, selectedKb, onKbChange, modelsAvailable, models, chatId, setChats, voteIsPending, isLoadingConversation }) {
    const { t } = useTranslation();
    const messagesEndRef = useRef(null);

    // A chat restored from a server conversation summary (see chatFromSummary /
    // App.jsx) carries `messages: null` until its content is fetched. Treat that
    // the same as "no messages yet" instead of crashing — the empty-chat view is
    // exactly right for it, and the real content replaces it once the fetch lands.
    const messages = rawMessages || [];

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    // Snap to the bottom ONLY when a new message appears (user submit or
    // assistant placeholder added). Don't follow streaming token-by-token —
    // the previous `[messages, isGenerating]` deps re-fired on every chunk
    // update and yanked the viewport away from anything the user was reading
    // mid-generation. `messages.length` only changes when the chat actually
    // grows by an entry; in-place content updates during streaming leave
    // length untouched and so the scroll position stays where the user put it.
    useEffect(() => {
        scrollToBottom();
    }, [messages.length]);

    const isEmpty = messages.length === 0;

    return (
        <div className={`chat-container ${isEmpty ? 'empty-state' : ''}`}>
            {!isEmpty && (
                // Keyed by chat: switching chats remounts the list, which
                // plays the chatViewIn entrance — a soft fade instead of an
                // instant content swap.
                <div className="chat-messages" key={chatId}>
                    {messages.map((msg, index) => {
                        if (msg.isArena) {
                            // Find the user question that preceded this arena response
                            let questionIndex = -1;
                            let question = '';
                            for (let i = index - 1; i >= 0; i--) {
                                if (messages[i].role === 'user') {
                                    questionIndex = i;
                                    question = messages[i].content || '';
                                    break;
                                }
                            }
                            // history_len_* must reflect the conversation BEFORE this turn's
                            // user question, so we slice up to (but not including) questionIndex.
                            const messagesBeforeRound = questionIndex >= 0
                                ? messages.slice(0, questionIndex)
                                : messages.slice(0, index);
                            return <ArenaMessageBubble key={index} message={msg} chatId={chatId} setChats={setChats} isGenerating={isGenerating} question={question} messagesBeforeRound={messagesBeforeRound} models={models} />;
                        }
                        return <MessageBubble key={index} message={msg} chatId={chatId} setChats={setChats} onRetry={onRetry} isLast={index === messages.length - 1} models={models} />;
                    })}

                    <div ref={messagesEndRef} />
                </div>
            )}

            {isEmpty && (
                // A server chat summary not yet opened carries `messages: null` (see
                // chatFromSummary / App.jsx's activeChatStillLoading) until its content
                // is fetched. Rendering it as the ordinary welcome screen — with a live
                // input — let a user type into it before the fetch resolved: the
                // optimistic append landed first and, since the load effect is guarded
                // on `messages === null`, the fetch then never re-fired and the restored
                // history was lost for that session. This state must look and behave
                // differently from a genuinely empty, brand-new chat.
                isLoadingConversation ? (
                    <div className="empty-chat-hero conversation-loading-hero">
                        <Loader size={28} className="conversation-loading-icon spinning" />
                        <h2>{t('restoringConversation')}</h2>
                    </div>
                ) : (
                    <div className="empty-chat-hero">
                        <img className="empty-chat-mark" src="/menon-icon.svg" alt="Менон" width={39} height={39} />
                        <h2>{t("emptyTitle")}</h2>
                    </div>
                )
            )}

            <div className={`chat-input-wrapper ${isEmpty ? 'centered' : ''}`}>
                <ChatInput
                    onSend={onSendMessage}
                    onStop={onStop}
                    generating={isGenerating}
                    disabled={isGenerating || voteIsPending || isLoadingConversation}
                    modelsAvailable={modelsAvailable}
                    kbs={kbs}
                    selectedKb={selectedKb}
                    onKbChange={onKbChange}
                    voteIsPending={voteIsPending}
                    isLoadingConversation={isLoadingConversation}
                />
            </div>
        </div>
    );
}

// ── Sources block ────────────────────────────────────────────────────────────
function SourceLink({ url, label }) {
    return (
        <a className="source-link" href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={12} className="sources-link-icon" />
            <span className="source-link-text">{label}</span>
        </a>
    );
}

// One grouped source. A single-URL doc keeps the old look (the title is the
// link). A multi-URL doc (e.g. a summary) looks like a source link too, but
// clicking it reveals its URLs inline — a disclosure that needs no hover, so it
// works on touch. A count badge + chevron signal that the row expands.
function SourceGroup({ title, urls }) {
    const [open, setOpen] = useState(false);

    if (urls.length === 1) {
        return (
            <li>
                <SourceLink url={urls[0]} label={title || formatSourceUrl(urls[0])} />
            </li>
        );
    }

    if (!title) {
        return (
            <>
                {urls.map((url, i) => (
                    <li key={i}><SourceLink url={url} label={formatSourceUrl(url)} /></li>
                ))}
            </>
        );
    }

    return (
        <li className={`source-group${open ? ' open' : ''}`}>
            <button
                type="button"
                className="source-group-head"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
            >
                <ExternalLink size={13} className="sources-link-icon" />
                <span className="source-group-title">{title}</span>
                <span className="source-group-count">{urls.length}</span>
                <ChevronDown size={14} className="source-group-chevron" />
            </button>
            {open && (
                <ul className="source-group-links">
                    {urls.map((url, i) => (
                        <li key={i}><SourceLink url={url} label={formatSourceUrl(url)} /></li>
                    ))}
                </ul>
            )}
        </li>
    );
}

function SourcesBlock({ sources }) {
    const { t } = useTranslation();
    const groups = groupSourcesByTitle(sources);
    if (groups.length === 0) return null;
    return (
        <div className="sources-block">
            <div className="sources-header">{t('sources')}</div>
            <ul className="sources-list">
                {groups.map((g, i) => (
                    <SourceGroup key={i} title={g.title} urls={g.urls} />
                ))}
            </ul>
        </div>
    );
}

// ── Message bubble ───────────────────────────────────────────────────────────
function CopyButton({ text, label, tip, align = 'left' }) {
    const [copied, setCopied] = useState(false);

    const handleCopy = () => {
        Promise.resolve(navigator.clipboard?.writeText(text)).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <Tooltip text={tip} side="top" align={align}>
            <button type="button" className="copy-btn" onClick={handleCopy} aria-label={label}>
                {copied ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}
            </button>
        </Tooltip>
    );
}

// Why the answer stopped (the person stopped it, or it failed) and, on the last
// message, a Retry under the text — the way chat apps put it. `statedAbove`: the
// reasoning block's header already says the answer was stopped, so the notice keeps
// only its Retry rather than a second "■ Остановлено".
function MessageNotice({ message, isLast, onRetry, statedAbove = false }) {
    const { t } = useTranslation();
    const { notice } = message;
    const failed = notice.kind === 'error';
    const canRetry = isLast && !!message.retry;
    if (statedAbove && !canRetry) return null;
    return (
        <div className={`message-notice ${notice.kind}`} role={failed ? 'alert' : undefined}>
            {!statedAbove && (
                <div className="message-notice-row">
                    {failed
                        ? <Wrench size={16} className="message-notice-icon" />
                        : <Stop size={14} className="message-notice-icon" />}
                    <span className="message-notice-text">{formatNotice(t, notice)}</span>
                </div>
            )}
            {canRetry && (
                <div className="message-notice-actions">
                    <button type="button" className="retry-btn" onClick={() => onRetry?.(message)}>
                        <RotateCw size={14} />
                        <span>{t('retryButton')}</span>
                    </button>
                </div>
            )}
        </div>
    );
}

function MessageBubble({ message, chatId, setChats, onRetry, isLast, models }) {
    const { t } = useTranslation();
    const isUser = message.role === 'user';

    if (isUser) {
        return (
            <div className="message-wrapper user">
                <div className="message-user-column">
                    <div className="message-bubble-user">
                        <div className="message-text">{message.content}</div>
                    </div>
                    <div className="message-actions-bar user-actions">
                        <CopyButton text={message.content} label={t('copyQuestion')} tip={t('tipCopyQuestion')} align="right" />
                    </div>
                </div>
            </div>
        );
    }

    // Split the answer from the model's <think> reasoning; merge that with the
    // separately-streamed thinkingContent into one reasoning disclosure above.
    const { answer, think } = extractReasoning(message.content || '');
    const reasoning = [message.thinkingContent, think].filter(Boolean).join('\n\n');
    const effectiveModelId = message.responseModelId || message.requestModelId;
    // A failure before any answer: the person only needs to know it could not be
    // answered now — not which pipeline stages ran or failed.
    const failedEmpty = message.notice?.kind === 'error' && !answer;
    const finished = !message.isStreaming;
    const stages = message.agentStages || [];
    const showsReasoning = !failedEmpty && hasReasoningBlock({
        stages, reasoning, pending: !message.content, isStreaming: !!message.isStreaming,
    });
    // The person's stop is stated once: in the reasoning block's header when there is
    // one, otherwise by the notice.
    const stoppedByUser = message.notice?.kind === 'stopped';

    return (
        <div className="message-wrapper assistant">
            <div className="message-content">
                {showsReasoning && (
                    <ReasoningBlock
                        stages={stages}
                        summary={message.agentSummary || null}
                        interrupted={!!message.interrupted || !!message.agentError}
                        stoppedByUser={stoppedByUser}
                        elapsedMs={endedAfterMs(message)}
                        isStreaming={!!message.isStreaming}
                        reasoning={reasoning}
                        pending={!message.content}
                    />
                )}
                {message.slowWarning && message.isStreaming && (
                    <div className="slow-warning-banner">{t('slowWarning')}</div>
                )}
                {answer && (
                    <div className="message-markdown prose">
                        <ReactMarkdown remarkPlugins={[remarkGfm]} components={ANSWER_COMPONENTS}>
                            {answer}
                        </ReactMarkdown>
                    </div>
                )}
                {message.notice && (
                    <MessageNotice message={message} isLast={isLast} onRetry={onRetry} statedAbove={stoppedByUser && showsReasoning} />
                )}

                {message.sources?.length > 0 && <SourcesBlock sources={message.sources} />}

                <div className="message-footer">
                    <div className="message-actions-bar">
                        {/* Copy only a finished answer: while it streams there is
                            nothing whole to copy, and a failed one has nothing. */}
                        {finished && answer && (
                            <CopyButton text={answer} label={t('copyAnswer')} tip={t('tipCopy')} />
                        )}
                        {/* Thumbs need the completion id the backend attaches
                            feedback to — it lands on the message only after a
                            response finishes streaming. */}
                        {message.completionId && finished && (
                            <MessageFeedback message={message} chatId={chatId} setChats={setChats} />
                        )}
                    </div>
                    {effectiveModelId && (
                        <span className="message-model-label">{modelLabel(effectiveModelId, models, t)}</span>
                    )}
                </div>
            </div>
        </div>
    );
}

// ── Arena Message bubble ─────────────────────────────────────────────────────
// «version · model» for a model id, as the picker names it; also for ids no longer listed.
function modelLabel(modelId, models, t, arenaSide) {
    if (!modelId) return '—';
    const entry = (models || []).find((m) => m.id === modelId) ?? {
        id: modelId,
        // Unlisted id (restored round, models not loaded yet): an @-suffix other
        // than menon-1.1 is a stand, as in the backend's participant rule.
        provider: modelId.includes('@') && !modelId.endsWith('@menon-1.1') ? 'external' : undefined,
    };
    const d = describeEntry(entry);
    if (arenaSide) {
        const prefix = `${d.standId}@`;
        const standVersion = arenaSide.kb?.startsWith(prefix) ? arenaSide.kb.slice(prefix.length) : entry.stand_version;
        const participant = describeArenaParticipant({
            model: d.llmId,
            stand_id: d.standId,
            stand_name: d.standName,
            stand_version: standVersion,
            llm_name: d.llmName,
        }, t);
        return [participant.label, participant.model].filter(Boolean).join(' · ');
    }
    return `${versionName({ standId: d.standId, standName: d.standName }, t)} · ${d.llmName}`;
}

// The vote buttons' own labels name the choice in «Голос учтён: «…».».
const VOTE_LABEL_KEYS = { a: 'arenaVoteLeftBetter', b: 'arenaVoteRightBetter', tie: 'arenaVoteTie', both_bad: 'arenaVoteBothBad' };

export function ArenaMessageBubble({ message, chatId, setChats, isGenerating, question, messagesBeforeRound, models }) {
    const { t } = useTranslation();
    const { arenaData } = message;
    // One vote per round: pending while the POST is in flight, «Голос учтён» + the thanks once
    // the server confirmed it, an error with «Повторить» if it failed. The hook's synchronous
    // guard drops every click while a vote is in flight (setState lags a render, so spammed
    // clicks used to sneak in before the buttons disabled) and every click after it landed.
    const vote = useOneShotSend({ failedKey: 'arenaVoteFailed', notYoursKey: 'feedbackNotYours' });
    const voting = vote.pending;
    const [activeDot, setActiveDot] = useState(0);
    const scrollRef = useRef(null);
    const [hintVisible, setHintVisible] = useState(true);

    useEffect(() => {
        if (!hintVisible) return;
        const t = setTimeout(() => setHintVisible(false), 1500);
        return () => clearTimeout(t);
    }, [hintVisible]);

    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const onScroll = () => {
            const idx = Math.round(el.scrollLeft / Math.max(el.clientWidth, 1));
            setActiveDot(Math.max(0, Math.min(1, idx)));
            setHintVisible(false);    // <- added line
        };
        el.addEventListener('scroll', onScroll, { passive: true });
        return () => el.removeEventListener('scroll', onScroll);
    }, []);

    // The arena round is only meaningful when BOTH sides actually produced a
    // response from a real model. If a side died (substitution exhausted or
    // any pre-stream error during streaming) its `model` stays null — voting
    // in that state would either poison the Elo store or hit the backend's
    // VoteRequest min_length=1 guard with a 422.
    const bothSidesReady = Boolean(arenaData?.a?.model && arenaData?.b?.model);
    // `vote.status === 'sent'` too: the confirmed vote hides the buttons even before the
    // parent re-renders this bubble with `voted: true`.
    const voted = Boolean(arenaData.voted) || vote.status === 'sent';
    const canVote = !voted && !isGenerating && bothSidesReady;

    const handleVote = (winner) => {
        if (arenaData.voted) return;
        if (!bothSidesReady) {
            console.warn('Arena vote suppressed: one or both sides have no model.');
            return;
        }

        // Stable bubble id (assigned at creation in App.jsx). Used in BOTH
        // setChats calls below so the success-path update finds the bubble
        // regardless of how many times the message object reference was
        // replaced by intervening optimistic updates. Previously we matched
        // by `m === message` which broke after the first setChats and caused
        // `voted: true` to never land — that bug let users spam-vote.
        const bubbleId = arenaData.bubbleId;
        if (!bubbleId) {
            // Legacy bubble (older session with no id). Block voting entirely
            // rather than risk the silent-no-op bug.
            console.error('Arena vote refused: bubble has no bubbleId.');
            return;
        }
        const updateBubble = (patch) => setChats(prev => prev.map(c => {
            if (c.id !== chatId) return c;
            return {
                ...c,
                messages: c.messages.map(m => (
                    m?.isArena && m?.arenaData?.bubbleId === bubbleId
                        ? { ...m, arenaData: { ...m.arenaData, ...patch } }
                        : m
                )),
            };
        }));

        // A comparison restored from the server carries the index it was stored under.
        // Recomputing over a restored message array is wrong: rounds that were never stored
        // leave gaps, so the recomputed number can name a different comparison — and the
        // backend would then set the winner on that one rather than refuse.
        const turnIndex = arenaData.turnIndex ?? arenaTurnIndex(messagesBeforeRound || []);
        const { historyA, historyB } = buildArenaHistories(messagesBeforeRound || []);
        const historyLenA = historyA.length;
        const historyLenB = historyB.length;

        vote.run(async () => {
            // Reveal names immediately (optimistic) — even if the POST fails, the
            // user has already seen the identities and hiding them again would
            // feel like a glitch. But DON'T mark `voted: true` yet — that gates
            // the vote buttons, and we want the user to be able to retry if the
            // POST fails. We finalise `voted: true` only after a successful POST.
            updateBubble({ namesRevealed: true, winner });
            // Through the API client (not raw fetch) so a signed-in voter's
            // Bearer token is attached and the vote is attributed to them.
            await submitArenaVote({
                model_a: arenaData.a.model,
                kb_a: arenaData.a.kb,
                model_b: arenaData.b.model,
                kb_b: arenaData.b.kb,
                participant_receipt_a: arenaData.a.participantReceipt,
                participant_receipt_b: arenaData.b.participantReceipt,
                winner,
                response_a: arenaData.a.content || '',
                response_b: arenaData.b.content || '',
                question: question || '',
                session_id: chatId || '',
                turn_index: turnIndex,
                history_len_a: historyLenA,
                history_len_b: historyLenB,
            });
            // Vote recorded: finalise voted=true so the bubble locks in.
            updateBubble({ voted: true, winner });
            // A failure keeps names revealed (no rollback of namesRevealed/winner) so the UI
            // doesn't visually flicker; the buttons stay for another try, «Повторить» re-sends it.
        }, { tag: winner });
    };

    const votedWinner = arenaData.winner || vote.tag;
    const voteSettled = voted && VOTE_LABEL_KEYS[votedWinner]
        ? t('arenaVoteSent').replace('{choice}', t(VOTE_LABEL_KEYS[votedWinner]))
        : null;
    const voteIcon = (winner, Icon, size) => (
        voting && vote.tag === winner ? <Loader size={size} className="feedback-spinner" /> : <Icon size={size} />
    );

    const segmentsA = parseThinkBlocks(arenaData.a.content || '', arenaData.a.thinkTime, arenaData.a.isStreaming);
    const segmentsB = parseThinkBlocks(arenaData.b.content || '', arenaData.b.thinkTime, arenaData.b.isStreaming);

    // Apply primary colors to the voted column if a/b — only after vote is
    // finalised (voted===true) so a failed POST doesn't leave phantom highlighting.
    const bgA = arenaData.voted && arenaData.winner === 'a' ? 'rgba(var(--primary-rgb), 0.1)' : 'transparent';
    const borderA = arenaData.voted && arenaData.winner === 'a' ? '2px solid var(--primary)' : '1px solid var(--border)';
    const bgB = arenaData.voted && arenaData.winner === 'b' ? 'rgba(var(--primary-rgb), 0.1)' : 'transparent';
    const borderB = arenaData.voted && arenaData.winner === 'b' ? '2px solid var(--primary)' : '1px solid var(--border)';

    return (
        <div className="message-wrapper assistant arena" style={{ maxWidth: '100%', marginBottom: '2rem' }}>
            <div className="arena-container">
                <div className="arena-dots" aria-hidden="true">
                    <span className={`arena-dot ${activeDot === 0 ? 'active' : ''}`} />
                    <span className={`arena-dot ${activeDot === 1 ? 'active' : ''}`} />
                    {hintVisible && <span className="arena-swipe-hint">{t('arenaSwipeHint')}</span>}
                </div>
                <div className="arena-scroll" ref={scrollRef}>
                <div className="arena-column a" style={{ flex: 1, backgroundColor: bgA, border: borderA, borderRadius: '12px', padding: '1rem', overflowX: 'auto', display: 'flex', flexDirection: 'column' }}>
                    <div className="arena-header" style={{ marginBottom: '1rem', fontWeight: 'bold', display: 'flex', justifyContent: 'space-between' }}>
                        <span>{(arenaData.voted || arenaData.namesRevealed) ? `A: ${modelLabel(arenaData.a.model, models, t, arenaData.a)}` : 'Model A'}</span>
                        {arenaData.voted && arenaData.winner === 'a' && <span style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}><Trophy size={16} /> Winner</span>}
                    </div>
                    <div className="message-markdown prose" style={{ flex: 1, paddingBottom: isGenerating ? '2rem' : '0' }}>
                        {segmentsA.map((seg, i) =>
                            seg.type === 'think' ? (
                                <ThinkBlock key={i} content={seg.content} thinkTime={seg.thinkTime} streaming={seg.streaming} />
                            ) : (
                                <ReactMarkdown key={i} remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>{seg.content}</ReactMarkdown>
                            )
                        )}
                        {!arenaData.a.content && arenaData.a.notice && (
                            <div className="message-notice error" role="alert"><div className="message-notice-row"><Wrench size={16} className="message-notice-icon" /><span className="message-notice-text">{formatNotice(t, arenaData.a.notice)}</span></div></div>
                        )}
                        {arenaData.a.isStreaming && <LoadingPhrase />}
                    </div>
                    {canVote && (
                        <div className="arena-vote-primary">
                            <button className="vote-btn vote-btn-primary" onClick={() => handleVote('a')} disabled={voting} aria-busy={(voting && vote.tag === 'a') || undefined}>
                                {voteIcon('a', ArrowCircleLeft, 18)}
                                {t('arenaVoteLeftBetter')}
                            </button>
                        </div>
                    )}
                </div>

                <div className="arena-column b" style={{ flex: 1, backgroundColor: bgB, border: borderB, borderRadius: '12px', padding: '1rem', overflowX: 'auto', display: 'flex', flexDirection: 'column' }}>
                    <div className="arena-header" style={{ marginBottom: '1rem', fontWeight: 'bold', display: 'flex', justifyContent: 'space-between' }}>
                        <span>{(arenaData.voted || arenaData.namesRevealed) ? `B: ${modelLabel(arenaData.b.model, models, t, arenaData.b)}` : 'Model B'}</span>
                        {arenaData.voted && arenaData.winner === 'b' && <span style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}><Trophy size={16} /> Winner</span>}
                    </div>
                    <div className="message-markdown prose" style={{ flex: 1, paddingBottom: isGenerating ? '2rem' : '0' }}>
                        {segmentsB.map((seg, i) =>
                            seg.type === 'think' ? (
                                <ThinkBlock key={i} content={seg.content} thinkTime={seg.thinkTime} streaming={seg.streaming} />
                            ) : (
                                <ReactMarkdown key={i} remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>{seg.content}</ReactMarkdown>
                            )
                        )}
                        {!arenaData.b.content && arenaData.b.notice && (
                            <div className="message-notice error" role="alert"><div className="message-notice-row"><Wrench size={16} className="message-notice-icon" /><span className="message-notice-text">{formatNotice(t, arenaData.b.notice)}</span></div></div>
                        )}
                        {arenaData.b.isStreaming && <LoadingPhrase />}
                    </div>
                    {canVote && (
                        <div className="arena-vote-primary">
                            <button className="vote-btn vote-btn-primary" onClick={() => handleVote('b')} disabled={voting} aria-busy={(voting && vote.tag === 'b') || undefined}>
                                {voteIcon('b', ArrowCircleRight, 18)}
                                {t('arenaVoteRightBetter')}
                            </button>
                        </div>
                    )}
                </div>
                </div>
            </div>

            {!arenaData.voted && !isGenerating && !bothSidesReady && (
                <div
                    className="arena-round-invalid"
                    style={{
                        marginTop: '1rem',
                        padding: '0.75rem 1rem',
                        borderRadius: '0.5rem',
                        background: 'rgba(var(--warning-rgb, 220, 130, 0), 0.1)',
                        border: '1px solid rgba(var(--warning-rgb, 220, 130, 0), 0.4)',
                        textAlign: 'center',
                        fontSize: '0.9rem',
                    }}
                >
                    {t('arenaRoundIncomplete')}
                </div>
            )}

            {canVote && (
                <div className="arena-vote-secondary" style={{ display: 'flex', justifyContent: 'center', gap: '1rem', marginTop: '1rem' }}>
                    <button className="vote-btn vote-btn-secondary" onClick={() => handleVote('tie')} disabled={voting} aria-busy={(voting && vote.tag === 'tie') || undefined}>{voteIcon('tie', Handshake, 16)}{t('arenaVoteTie')}</button>
                    <button className="vote-btn vote-btn-secondary" onClick={() => handleVote('both_bad')} disabled={voting} aria-busy={(voting && vote.tag === 'both_bad') || undefined}>{voteIcon('both_bad', ThumbsDown, 16)}{t('arenaVoteBothBad')}</button>
                </div>
            )}

            <FeedbackStatus send={vote} settled={voteSettled} className="centered arena-vote-status" />
        </div>
    );
}
