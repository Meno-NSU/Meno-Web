import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { setLanguage } from '../i18n.js';
import VersionPicker from './VersionPicker.jsx';

const small = 'gemma-4-12B-it';
const large = 'gemma-4-26B-A4B-it';
const fast = 'menon-1.1';
const entry = (llm, stand, extra) => ({ id: llm + '@' + stand, stand_id: stand, llm_id: llm, ...extra });
const catalog = [
    { id: small, stand_id: 'menon-1.0' }, { id: large },
    entry(small, fast), entry(large, fast), entry(large, 'ragu'), entry(small, 'ragu'),
];

function Interactive({ initial, onSelect, ...props }) {
    const [selected, pick] = useState(initial);
    return <VersionPicker {...props} selectedModel={selected} onSelect={id => { pick(id); onSelect(id); }} />;
}

function setup(models = catalog, initial = large + '@ragu') {
    const events = { onSelect: vi.fn(), onOpen: vi.fn(), onRequireAuth: vi.fn() };
    const ui = list => <Interactive models={list} initial={initial} {...events} />;
    const { container, rerender } = render(ui(models));
    const trigger = container.querySelector('.model-dropdown-trigger');
    fireEvent.click(trigger, { detail: 1 });
    const menu = within(screen.getByRole('dialog'));
    return { ...events, trigger, menu, update: list => rerender(ui(list)) };
}

afterEach(() => setLanguage('ru'));

describe('Meno version picker', () => {
    it('shows two versions and one check, without a legacy item or an LLM selector', () => {
        const { trigger, menu, onOpen } = setup();
        expect(trigger).toHaveAccessibleName('Менон 6.3 RAGU · Gemma 4 26B');
        expect(trigger).toHaveTextContent(/^Менон 6\.3 RAGU$/);
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(onOpen).toHaveBeenCalledOnce();
        expect(screen.getByRole('dialog', { name: 'Модель' })).toBeVisible();
        expect(menu.getByRole('heading', { name: 'Модель' })).toBeVisible();
        expect(menu.getAllByRole('button')).toHaveLength(2);
        expect(menu.getByRole('button', { name: 'Менон 6.3 RAGU' }))
            .toHaveAccessibleDescription(/Думает чуть дольше\.\s+Ищет сложные связи в графе знаний/);
        expect(menu.getByRole('button', { name: 'Менон 2 Fast' }))
            .toHaveAccessibleDescription(/Обычно отвечает быстрее\.\s+Подходит для большинства вопросов/);
        expect(menu.getByRole('button', { pressed: true })).toHaveTextContent('Менон 6.3 RAGU');
        expect(menu.queryByText(/Gemma|Языковая модель|12B|26B|Менон 1 Fast/)).toBeNull();
    });

    it('chooses the active route and restores focus on keyboard activation', () => {
        const { trigger, menu, onSelect } = setup();
        fireEvent.click(menu.getByText('Менон 2 Fast'));
        expect(trigger).toHaveTextContent(/^Менон 2 Fast$/);
        expect(trigger).toHaveAccessibleName('Менон 2 Fast · Gemma 4 26B');
        expect(trigger).toHaveAttribute('aria-expanded','false');
        expect(trigger).toHaveFocus();
        expect(onSelect).toHaveBeenCalledOnce();
        expect(onSelect).toHaveBeenCalledWith(large + '@' + fast);
    });

    it('does not force keyboard focus onto the trigger after a tap', () => {
        const { trigger, menu } = setup();
        fireEvent.click(menu.getByText('Менон 2 Fast'), { detail: 1 });
        expect(trigger).toHaveTextContent(/^Менон 2 Fast$/);
        expect(trigger).not.toHaveFocus();
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
    });

    it('keeps the two family labels mounted across repeated selections', () => {
        const { trigger, menu } = setup();
        const title = trigger.querySelector('.version-trigger-version');
        const layers = [...title.querySelectorAll('[data-family]')];
        expect(layers).toHaveLength(2);
        for (const text of ['Менон 2 Fast', 'Менон 6.3 RAGU', 'Менон 2 Fast']) {
            if (trigger.getAttribute('aria-expanded') === 'false') fireEvent.click(trigger, {detail:1});
            fireEvent.click(menu.getByText(text));
            expect(trigger.querySelector('.version-trigger-version')).toBe(title);
            expect([...trigger.querySelectorAll('[data-family]')].every((el, i) => el === layers[i])).toBe(true);
            expect(trigger.querySelectorAll('[data-family][aria-hidden=false]')).toHaveLength(1);
            expect(title.textContent).toBe(text);
        }
    });

    it('does not carry a reserve from RAGU to a healthy Fast', () => {
        const { menu, trigger, onSelect } = setup(catalog.filter(m => m.id !== large+'@ragu'), small+'@ragu');
        expect(trigger).toHaveAccessibleName(/Gemma 4 12B/);
        fireEvent.click(menu.getByText('Менон 2 Fast'));
        expect(onSelect).toHaveBeenCalledWith(large+'@'+fast);
    });

    it.each(['unreachable', 'rate_limited'])('uses the reserve when 26B is %s and recovers while open', state => {
        const down = catalog.map(m => m.id === large+'@ragu' ? {...m, status:{state}} : m);
        const { menu, trigger, update } = setup(down);
        expect(trigger).toHaveAccessibleName(/Gemma 4 12B/);
        expect(menu.queryByText(/Gemma|12B|26B/)).toBeNull();
        update(catalog);
        expect(trigger).toHaveAccessibleName(/Gemma 4 26B/);
        expect(menu.getAllByRole('button')).toHaveLength(2);
    });

    it('does not let a saved 12B id pin an available pair to the reserve', () => {
        const { trigger, menu, onSelect } = setup([...catalog].reverse(), small+'@ragu');
        expect(trigger).toHaveAccessibleName(/26B/);
        fireEvent.click(menu.getByText('Менон 6.3 RAGU'));
        expect(onSelect).toHaveBeenCalledWith(large+'@ragu');
    });

    it('preserves the provider and login choices of an independent stand', () => {
        const { menu, onSelect } = setup([entry('a','lab',{llm_name:'Alpha'}),entry('b','lab',{llm_name:'Beta'})], 'a@lab');
        fireEvent.click(menu.getByText('Beta'));
        expect(onSelect).toHaveBeenCalledWith('b@lab');
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it.each([{ requires_auth: true }, { status: { state: 'unreachable' } }])('skips an unusable match %j', extra => {
        const { menu, onSelect } = setup([entry(small, 'ragu'), entry(small, fast, extra), entry(large, fast)], small + '@ragu');
        fireEvent.click(menu.getByText('Менон 2 Fast'));
        expect(onSelect).toHaveBeenCalledWith(large + '@' + fast);
    });

    it('retains unavailability details and disables an unavailable version', () => {
        const down = { status: { state: 'unreachable' } };
        const limited = { status: { state: 'rate_limited', until: new Date(Date.now() + 600000).toISOString() } };
        const { menu, onSelect } = setup([entry(small, fast, down), entry(large, 'ragu', limited), entry(small, 'ragu', down)]);
        const row = menu.getByText('Менон 2 Fast').closest('button');
        expect(row).toBeDisabled();
        fireEvent.click(row);
        expect(menu.getByText(/перегружена до .*10 мин/).closest('button')).toBeDisabled();
        expect(onSelect).not.toHaveBeenCalled();
    });

    it('offers login when the only available model is locked', () => {
        const { menu, onSelect, onRequireAuth } = setup([entry(small, fast, {requires_auth:true})]);
        fireEvent.click(menu.getByText('Менон 2 Fast'));
        expect(onRequireAuth).toHaveBeenCalledOnce();
        expect(onSelect).not.toHaveBeenCalled();
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('updates an open menu on refresh without leaving stale choices', () => {
        const { update, menu } = setup();
        update([entry(large,'ragu')]);
        expect(menu.queryByText('Менон 2 Fast')).toBeNull();
        expect(menu.queryByText('12B')).toBeNull();
        update(catalog);
        expect(menu.getByText('Менон 2 Fast')).toBeTruthy();
    });

    it('does not revive the legacy version when no active models are left', () => {
        const { menu, trigger } = setup(catalog.slice(0,2), small);
        expect(trigger).toHaveAccessibleName('Нет доступных моделей');
        expect(menu.getByText('Нет доступных моделей')).toBeTruthy();
        expect(menu.queryByText(/Fast/)).toBeNull();
    });

    it('supports keyboard navigation, Escape and focus restoration', () => {
        const { menu, trigger } = setup();
        const ragu = menu.getByText('Менон 6.3 RAGU').closest('button');
        ragu.focus();
        fireEvent.keyDown(ragu, { key: 'ArrowDown' });
        expect(menu.getByText('Менон 2 Fast').closest('button')).toHaveFocus();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(trigger).toHaveFocus();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
    });

    it('closes on an outside press without moving focus to the trigger', () => {
        const { trigger } = setup();
        fireEvent.pointerDown(document.body);
        expect(trigger).not.toHaveFocus();
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('uses English and retains the names of additional stands', () => {
        setLanguage('en');
        const { menu, trigger } = setup([...catalog, entry('x', 'lab', {stand_name: 'Lab'})]);
        expect(trigger).toHaveAccessibleName('Meno 6.3 RAGU · Gemma 4 26B');
        expect(trigger).toHaveTextContent(/^Meno 6\.3 RAGU$/);
        expect(menu.getByRole('heading', { name: 'Model' })).toBeVisible();
        expect(menu.getByRole('button', { name: 'Lab' })).not.toHaveAccessibleDescription();
        expect(menu.getByRole('button', { name: 'Meno 6.3 RAGU' }))
            .toHaveAccessibleDescription(/Takes a little longer\.\s+.*knowledge graph/);
        expect(menu.getByRole('button', { name: 'Meno 2 Fast' }))
            .toHaveAccessibleDescription(/Usually answers faster\.\s+.*most questions/);
        for (const text of ['Meno 6.3 RAGU', 'Meno 2 Fast', 'Lab']) expect(menu.getByText(text)).toBeTruthy();
        expect(menu.queryByText('Meno 1 Fast')).toBeNull();
    });
});
