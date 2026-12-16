import { useState, useRef, useEffect } from 'react';
import { Send, Database } from './icons.jsx';
import { useTranslation } from '../i18n.js';
import './ChatInput.css';

export default function ChatInput({ onSend, onStop, generating = false, disabled, modelsAvailable = true, kbs = [], selectedKb = '', onKbChange, voteIsPending = false, isLoadingConversation = false }) {
    const { t } = useTranslation();
    const [input, setInput] = useState('');
    const textareaRef = useRef(null);

    const isSendBlocked = !modelsAvailable;
    const isDisabled = disabled || isSendBlocked;
    const canSend = !!input.trim() && !isDisabled;
    const actionLabel = generating ? t('stopWaiting') : isSendBlocked ? t('noModelsSendBlocked') : t('sendMessage');

    const handleInput = (e) => {
        setInput(e.target.value);

        // Auto-resize textarea
        if (textareaRef.current) {
            textareaRef.current.style.height = 'auto';
            textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
        }
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSubmit(e);
        }
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (input.trim() && !isDisabled) {
            onSend(input.trim());
            setInput('');

            // Reset textarea height
            if (textareaRef.current) {
                textareaRef.current.style.height = 'auto';
            }
        }
    };

    useEffect(() => {
        const mobile = window.matchMedia?.('(max-width: 768px), (hover: none) and (pointer: coarse)')?.matches;
        const textarea = textareaRef.current;
        // On touch screens the keyboard opens in response to the user's tap.
        // Keep desktop's quick start only while no control owns focus.
        if (!mobile && textarea && !textarea.disabled && document.activeElement === document.body) {
            textarea.focus({ preventScroll: true });
        }
    }, [isSendBlocked]);

    const placeholder = isSendBlocked ? t('noModelsSendBlocked')
        : isLoadingConversation ? t('restoringConversation')
        : voteIsPending ? t('arenaVotePromptPending')
        : t('placeholder');

    return (
        <div className="input-container">
            <form onSubmit={handleSubmit} className="input-form">
                <textarea
                    ref={textareaRef}
                    value={input}
                    onChange={handleInput}
                    onKeyDown={handleKeyDown}
                    placeholder={placeholder}
                    aria-label={placeholder}
                    className="chat-textarea"
                    rows={1}
                    disabled={isDisabled}
                />

                <div className="input-actions-right">
                    {/* KB selector hidden while there's only one knowledge base —
                        it just takes space without offering a choice. Re-enable
                        once multiple KBs land by flipping this guard back to
                        `kbs.length > 0`. */}
                    {kbs.length > 1 && (
                        <div className="kb-selector-wrapper">
                            <select
                                className="kb-selector"
                                value={selectedKb}
                                onChange={(e) => onKbChange && onKbChange(e.target.value)}
                                title={t("knowledgeBase")}
                            >
                                {kbs.map(kb => (
                                    <option
                                        key={kb.id}
                                        value={kb.id}
                                        disabled={kb.available === false}
                                    >
                                        {kb.name || kb.id}{kb.available === false ? ` (${t('kbUnavailable')})` : ''}
                                    </option>
                                ))}
                            </select>
                            <Database size={16} className="kb-icon" />
                        </div>
                    )}

                    <div className="send-btn-wrapper">
                        <button
                            type={generating ? 'button' : 'submit'}
                            className={`send-btn ${generating ? 'stop' : canSend ? 'active' : ''}`}
                            disabled={!generating && !canSend}
                            onClick={generating ? onStop : undefined}
                            title={actionLabel}
                            aria-label={actionLabel}
                        >
                            <Send size={22} />
                        </button>
                        {isSendBlocked && (
                            <div className="no-models-tooltip">{t('noModelsSendBlocked')}</div>
                        )}
                    </div>
                </div>
            </form>
            <div className="input-footer">
                <span className="input-disclaimer">{t("disclaimer")}</span>
            </div>
        </div>
    );
}
