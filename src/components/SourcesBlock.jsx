import { useRef, useState } from 'react';
import { useTranslation } from '../i18n.js';
import { saveSourceMarks } from '../services/api.js';
import { sourceDetails } from '../services/sourceDetails.js';
import { isInterruptedAssistant } from '../services/chatTurns.js';
import { groupSourcesByTitle, formatSourceUrl } from '../services/sourceGrouping.js';
import { ChevronDown, FileText, Globe, MinusCircle, MoreHorizontal, Undo } from './icons.jsx';
import Expandable from './Expandable.jsx';
import Tooltip from './Tooltip.jsx';
import './SourcesBlock.css';

function SiteIcon({ info }) {
    const [failed, setFailed] = useState(false);
    if (info?.pdf) return <FileText className="source-file" size={17} />;
    if (!info?.icon || failed) return <Globe size={16} />;
    return <img src={info.icon} width="16" height="16" alt="" loading="lazy" decoding="async"
        onError={() => setFailed(true)} />;
}

function GroupIcons({ urls }) {
    // Group variants of the NSU wordmark. Individual links keep their site colours.
    const nsuMarks = ['/sites/nsu.png', '/sites/education.ico', '/sites/ttc.nsu.ru.png'];
    const icons = new Map();
    for (const url of urls) {
        const info = sourceDetails(url);
        const brand = nsuMarks.includes(info.icon) ? 'nsu' : info.icon;
        const key = info.pdf ? 'pdf' : brand || 'site';
        if (!icons.has(key)) icons.set(key, info);
        if (icons.size === 3) break;
    }
    return (
        <span className="source-icon-stack" aria-hidden="true">
            {[...icons].map(([key, info]) => (
                <span key={key} className="source-icon"><SiteIcon info={info} /></span>
            ))}
        </span>
    );
}

function SourceRow({ url, title, editing, marked, disabled, onToggle }) {
    const { t } = useTranslation();
    const info = sourceDetails(url);
    if (!info) return null;
    const label = title || formatSourceUrl(url);
    const action = t(marked ? 'sourceUndo' : 'sourceMark');
    return (
        <li className={'source-row' + (marked ? ' source-marked' : '')}>
            <a className="source-link" href={url} title={url} target="_blank" rel="noopener noreferrer">
                <span className="source-icon"><SiteIcon info={info} /></span>
                <span className="source-link-text">{label}</span>
                <span className="source-meta">
                    {info.pdf && <span className="source-pdf">PDF</span>}
                    {title && <span className="source-host">{info.host}</span>}
                </span>
            </a>
            {editing && (
                <button type="button" className="source-toggle" aria-pressed={marked}
                    aria-label={action + ' · ' + label + (title ? ' · ' + info.host : '')}
                    title={action} disabled={disabled} onClick={() => onToggle(url)}>
                    {marked ? <Undo size={17} /> : <MinusCircle size={18} />}
                </button>
            )}
        </li>
    );
}

function Group({ title, urls, editing, marked, ...rest }) {
    const [open, setOpen] = useState(false);
    const row = (url, label) => <SourceRow key={url} url={url} title={label}
        editing={editing} marked={marked.has(url)} {...rest} />;
    if (urls.length === 1) return row(urls[0], title);
    if (!title) return urls.map(url => row(url));
    return (
        <li className="source-group">
            <button className="source-group-head" type="button" aria-expanded={editing || open}
                disabled={editing} onClick={() => setOpen(value => !value)}>
                <GroupIcons urls={urls} />
                <span className="source-link-text">{title}</span>
                <span className="source-group-count">{urls.length}</span>
                {!editing && <ChevronDown size={15} />}
            </button>
            <Expandable open={editing || open}>
                <ul className="source-group-links">{urls.map(url => row(url))}</ul>
            </Expandable>
        </li>
    );
}

export default function SourcesBlock({ message, chatId, setChats }) {
    const { t } = useTranslation();
    const [draft, setDraft] = useState(null);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const editButton = useRef(null);
    const { sources = [], completionId, irrelevantSourceIndices = [] } = message;
    const saved = new Set(irrelevantSourceIndices.map(i => sources[i]?.source_url?.trim()).filter(Boolean));
    const editing = draft !== null;
    const marked = draft ?? saved;
    const canEdit = Boolean(completionId && chatId && setChats && !message.isStreaming && !isInterruptedAssistant(message));
    const safe = sources.filter(s => sourceDetails(s?.source_url));
    if (!safe.length) return null;
    const groups = groupSourcesByTitle(editing ? safe : safe.filter(s => !saved.has(s.source_url.trim())));

    function close() {
        setFailed(false);
        setDraft(null);
        requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
    }
    function toggle(url) {
        const next = new Set(draft);
        if (next.has(url)) next.delete(url);
        else next.add(url);
        setDraft(next);
        setFailed(false);
    }
    async function save() {
        if (busy) return;
        const indices = sources.flatMap((s, i) => draft.has(s?.source_url?.trim()) ? [i] : []);
        setBusy(true);
        setFailed(false);
        try {
            const confirmed = await saveSourceMarks(chatId, completionId, indices);
            setChats(prev => prev.map(chat => chat.id !== chatId ? chat : {
                ...chat,
                messages: chat.messages.map(m => m.completionId === completionId
                    ? { ...m, irrelevantSourceIndices: confirmed } : m),
            }));
            close();
        } catch {
            setFailed(true);
        } finally {
            setBusy(false);
        }
    }
    return (
        <section className={'sources-block' + (editing ? ' editing' : '')} aria-label={t('sources')}
            onKeyDown={event => { if (editing && !busy && event.key === 'Escape') close(); }}>
            <header className="sources-bar">
                <span className="sources-header">{t('sources')}</span>
                {canEdit && !editing && <>
                    {saved.size > 0 && <button type="button" className="source-hidden" onClick={() => setDraft(saved)}>
                        {t('sourceHidden')} · {saved.size}
                    </button>}
                    <Tooltip text={t('sourceEdit')} align="right">
                        <button className="source-edit" type="button" ref={editButton} aria-label={t('sourceEdit')}
                            onClick={() => setDraft(saved)}><MoreHorizontal size={20} /></button>
                    </Tooltip>
                </>}
                {editing && <>
                    <button type="button" autoFocus disabled={busy} onClick={close}>{t('sourceCancel')}</button>
                    <button type="button" className="source-save" disabled={busy} onClick={save}>
                        {t(busy ? 'sourceSaving' : 'sourceSave')}
                    </button>
                </>}
            </header>
            {editing && <p className="source-hint">{t('sourceHint')}</p>}
            {failed && <p role="alert" className="source-error">{t('sourceSaveFailed')}</p>}
            {groups.length === 0 && <p className="source-hint">{t('sourceEmpty')}</p>}
            <ul className="sources-list">
                {groups.map(group => <Group key={group.title} {...group} editing={editing}
                    marked={marked} disabled={busy} onToggle={toggle} />)}
            </ul>
        </section>
    );
}
