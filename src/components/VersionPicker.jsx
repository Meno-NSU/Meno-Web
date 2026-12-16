import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Lock } from './icons.jsx';
import { useTranslation } from '../i18n.js';
import Tooltip from './Tooltip.jsx';
import {
    MENON_11, RAGU, chatCatalog, chatModels, defaultModelId, describeEntry, groupByVersion,
    isAvailable, isUsable, versionModelName, versionName,
} from '../services/versions.js';
import './VersionPicker.css';

// Stack the two numbers in one grid cell. Only their opacity changes.
// The selected number is real text. CSS paints the other one while it fades
// out so a quick reversal needs neither a timer nor a second accessible label.
function VersionTitle({ standId, label, t }) {
    const names = { [RAGU]: t('versionRaguShort'), [MENON_11]: t('versionMenon11Short') };
    if (standId !== RAGU && standId !== MENON_11) return label;
    const prefix = names[RAGU].slice(0, names[RAGU].lastIndexOf(' ') + 1);
    if (!names[MENON_11].startsWith(prefix)) return names[standId];
    return (
        <>{prefix}<span className="version-numbers">
            {Object.entries(names).map(([id, name]) => {
                const number = name.slice(prefix.length);
                const selected = id === standId;
                return (
                    <span key={id} data-number={number} aria-hidden={!selected}>
                        {selected ? number : null}
                    </span>
                );
            })}
        </span></>
    );
}

// Pick the route of the destination version. A reserve on one stand
// must never override a healthy primary on the other.
function versionTarget(group) {
    const ready = group.entries.filter(isAvailable);
    const preferred = defaultModelId(ready);
    return ready.find(m => m.id === preferred) ?? ready[0];
}

function statusLabel(model, t) {
    if (isAvailable(model)) return model.requires_auth ? t('signIn') : '';
    const label = t(model.status.state === 'rate_limited' ? 'modelStateRateLimited' : 'modelStateUnreachable');
    const until = new Date(model.status.until);
    const mins = Math.round((until.getTime() - Date.now()) / 60000);
    if (!(mins > 0)) return label;
    const time = t('modelStateUntil')
        .replace('{hh}', String(until.getHours()).padStart(2, '0'))
        .replace('{mm}', String(until.getMinutes()).padStart(2, '0'))
        .replace('{mins}', String(mins));
    return label + ' ' + time;
}

function VersionRow({ group, current, choose, t }) {
    const selected = group.standId === current?.standId;
    const target = versionTarget(group);
    return (
        <button type="button" className="version-row" data-mode={group.standId}
            aria-pressed={selected} disabled={!target} onClick={() => choose(target, hasAlternatives(group))}>
            <span>{versionName(group, t)}</span>
            {!target ? <small>{group.entries.length === 1 ? statusLabel(group.entries[0], t) : t('versionUnavailable')}</small> : target.requires_auth
                ? <Lock size={16} title={t('modelRequiresAuth')} />
                : <Check size={18} className="version-check" aria-hidden="true" />}
        </button>
    );
}

// A primary/reserve pair is one option. Preserve any other choices supplied
// by the server (e.g. a separate provider requiring sign-in).
function hasAlternatives(group) {
    return group?.entries.length > 1 && group.entries.some(isUsable);
}

function ModelChoices({ group, selectedModel, choose, t }) {
    return (
        <div className="model-choices" role="group" aria-label={t('modelChoice')}>
            <div className="model-family">{t('modelChoice')}</div>
            <div className="model-options">
                {group.entries.map(m => {
                    const label = statusLabel(m, t);
                    return (
                        <button type="button" key={m.id} aria-pressed={m.id === selectedModel}
                            className="model-option" disabled={!isAvailable(m)}
                            title={m.requires_auth ? t('modelRequiresAuth') : label}
                            onClick={() => choose(m)}>
                            <span>{versionModelName(describeEntry(m))}</span>
                            {label && <small>{m.requires_auth && <Lock size={12} />}{label}</small>}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export default function VersionPicker({ models, selectedModel, onSelect, onRequireAuth, onOpen }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const root = useRef(null);
    const trigger = useRef(null);
    const panel = useRef(null);
    const id = useId();
    const { models: entries, routes } = chatCatalog(chatModels(models));
    const selected = routes.get(selectedModel) ?? selectedModel;
    const groups = groupByVersion(entries);
    const entry = entries.find(m => m.id === selected);
    const current = entry && describeEntry(entry);
    const group = groups.find(g => g.standId === current?.standId) ?? groups[0];
    const label = current ? versionName(current, t) : t(group ? 'model' : 'noModelsAvailable');
    const llm = current && versionModelName(current);
    const hint = llm
        ? <>{label} · <span className="version-trigger-model">{llm}</span></>
        : t('tipModelSelect');

    function dismiss() {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
    }

    useEffect(() => {
        if (!open) return;
        const outside = e => {
            if (!root.current?.contains(e.target)) setOpen(false);
        };
        const escape = e => {
            if (e.key === 'Escape') dismiss();
        };
        document.addEventListener('pointerdown', outside);
        document.addEventListener('focusin', outside);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('pointerdown', outside);
            document.removeEventListener('focusin', outside);
            document.removeEventListener('keydown', escape);
        };
    }, [open]);

    function show(focusFirst) {
        setOpen(true);
        onOpen?.();
        if (focusFirst) requestAnimationFrame(() => {
            const el = panel.current;
            if (!el || el.inert) return;
            const first = el.querySelector('.version-row[aria-pressed="true"]:enabled')
                ?? el.querySelector('.version-row:enabled') ?? el.querySelector('button');
            first?.focus();
        });
    }

    function choose(model, keepOpen = false) {
        if (model.requires_auth) {
            dismiss();
            onRequireAuth?.();
            return;
        }
        onSelect(model.id);
        if (!keepOpen) dismiss();
    }

    function navigate(e) {
        if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) return;
        e.preventDefault();
        const buttons = [...panel.current.querySelectorAll('button:enabled')];
        const step = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : -1;
        const next = (buttons.indexOf(e.target) + step + buttons.length) % buttons.length;
        buttons[next]?.focus();
    }

    return (
        <div className="model-dropdown" ref={root}>
            <Tooltip text={hint} align="left">
                <button ref={trigger} type="button" className={'model-dropdown-trigger' + (group ? '' : ' no-models')}
                    data-mode={current?.standId}
                    aria-label={[label, llm].filter(Boolean).join(' · ')}
                    aria-haspopup="dialog" aria-expanded={open} aria-controls={id}
                    onClick={e => open ? dismiss() : show(e.detail === 0)}
                    onKeyDown={e => {
                        if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            show(true);
                        }
                    }}>
                    <span className="version-trigger-version">
                        <VersionTitle standId={current?.standId} label={label} t={t} />
                    </span>
                    <ChevronDown size={16} className="model-dropdown-chevron" />
                </button>
            </Tooltip>
            <div ref={panel} id={id} className="model-dropdown-menu" role="dialog"
                aria-label={t('versionHint')} aria-hidden={!open} inert={!open} onKeyDown={navigate}>
                {groups.map(g => <VersionRow key={g.standId} group={g} current={current} choose={choose} t={t} />)}
                {hasAlternatives(group) && <ModelChoices group={group} selectedModel={selected} choose={choose} t={t} />}
                {!group && <p className="no-models-hint">{t('noModelsAvailable')}</p>}
            </div>
        </div>
    );
}
