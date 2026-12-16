import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, screen, within } from '@testing-library/react';
import VersionPicker from './VersionPicker.jsx';
import { setLanguage } from '../i18n.js';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/components/VersionPicker.css', 'utf-8');
const barCss = readFileSync('src/components/SettingsBar.css', 'utf-8');

const entry = (id, standId, standName, llmId, llmName, extra = {}) => ({
    id, provider: 'vllm', stand_id: standId, stand_name: standName, llm_id: llmId, llm_name: llmName, ...extra,
});

const V10 = [
    entry('meno-lite', 'menon-1.0', 'Менон 1.0', 'meno-lite', 'meno-lite'),
    entry('gemma-4-12B-it', 'menon-1.0', 'Менон 1.0', 'gemma-4-12B-it', 'Gemma 4 12B'),
];
const V11 = [
    entry('meno-lite@menon-1.1', 'menon-1.1', 'Менон 1.1', 'meno-lite', 'meno-lite'),
    entry('gemma-4-12B-it@menon-1.1', 'menon-1.1', 'Менон 1.1', 'gemma-4-12B-it', 'Gemma 4 12B'),
];
const PROD = [...V10, ...V11];

function setup(props = {}) {
    const onSelect = vi.fn();
    const onRequireAuth = vi.fn();
    const onOpen = vi.fn();
    const all = { models: PROD, selectedModel: 'meno-lite', onSelect, onRequireAuth, onOpen, ...props };
    const utils = render(<VersionPicker {...all} />);
    const open = () => fireEvent.click(utils.container.querySelector('.model-dropdown-trigger'));
    const menu = () => within(document.querySelector('.model-dropdown-menu'));
    return { ...utils, onSelect, onRequireAuth, onOpen, open, menu };
}

afterEach(() => setLanguage('ru'));

describe('VersionPicker', () => {
    it('shows the product name for the default model in the trigger', () => {
        const { container } = setup({ selectedModel: 'gemma-4-12B-it@menon-1.1' });
        expect(container.querySelector('.version-trigger-version').textContent).toBe('Менон 2 Fast');
        expect(container.querySelector('.version-trigger-model')).toBeNull();
    });

    it('opens on the list of versions and calls onOpen', () => {
        const { open, onOpen } = setup();
        open();
        expect(onOpen).toHaveBeenCalledTimes(1);
        expect(screen.getByText('Версия')).toBeTruthy();
        const rows = document.querySelectorAll('.version-row');
        expect(rows).toHaveLength(2);
        expect(rows[0].textContent).toBe('Менон 2 Fast');
        expect(rows[1].textContent).toContain('Менон 1 Fast');
        expect(rows[1].textContent).toContain('meno-lite');
        expect(document.querySelector('.model-item-name')).toBeNull();
    });

    it('lists RAGU first and marks Менон 1 Fast as legacy', () => {
        const RAGU = [
            entry('meno-lite@ragu', 'ragu', 'RAGU v3k', 'meno-lite', 'meno-lite', { provider: 'external' }),
            entry('gemma-4-12B-it@ragu', 'ragu', 'RAGU v3k', 'gemma-4-12B-it', 'Gemma 4 12B', { provider: 'external' }),
        ];
        const { open } = setup({ models: [...V10, ...V11, ...RAGU], selectedModel: 'gemma-4-12B-it@ragu' });
        open();
        const names = [...document.querySelectorAll('.version-row-name')].map((n) => n.textContent);
        expect(names).toEqual(['Менон 6.3 RAGU', 'Менон 2 Fast', 'Менон 1 Fast Устаревший']);
        expect(document.querySelector('.version-row.active').textContent).toBe('Менон 6.3 RAGU');
        const tags = document.querySelectorAll('.version-row-tag');
        expect(tags).toHaveLength(1);
        expect(tags[0].closest('.version-row').textContent).toContain('Менон 1 Fast');
    });

    it('goes to the models of a version and back', () => {
        const { open, menu } = setup();
        open();
        fireEvent.click(menu().getByText('Менон 2 Fast'));
        expect(menu().getByText('Модель')).toBeTruthy();
        expect(menu().getByText('meno-lite')).toBeTruthy();
        expect(menu().getByText('Gemma 4 12B')).toBeTruthy();
        expect(document.querySelector('.version-back').textContent).toBe('Менон 2 Fast');
        fireEvent.click(document.querySelector('.version-back'));
        expect(document.querySelectorAll('.version-row')).toHaveLength(2);
    });

    it('selects a model and closes the menu', () => {
        const { open, onSelect, menu } = setup();
        open();
        fireEvent.click(menu().getByText('Менон 2 Fast'));
        fireEvent.click(menu().getByText('Gemma 4 12B'));
        expect(onSelect).toHaveBeenCalledWith('gemma-4-12B-it@menon-1.1');
        expect(document.querySelector('.model-dropdown-menu')).toBeNull();
    });

    it('selects the only model of a version at once', () => {
        const cag = { id: 'lite@cag', provider: 'external', stand_id: 'cag', stand_name: 'CAG', llm_id: 'lite', llm_name: 'meno-lite' };
        const { open, onSelect } = setup({ models: [...PROD, cag] });
        open();
        fireEvent.click(screen.getByText('CAG'));
        expect(onSelect).toHaveBeenCalledWith('lite@cag');
    });

    it('disables a version whose models are all unavailable', () => {
        const down = { status: { state: 'unreachable' } };
        const ragu = [
            entry('a@ragu', 'ragu', 'RAGU', 'a', 'a', down),
            entry('b@ragu', 'ragu', 'RAGU', 'b', 'b', down),
        ];
        const { open, onSelect, onRequireAuth } = setup({ models: [...PROD, ...ragu] });
        open();
        const row = screen.getByText('Менон 6.3 RAGU').closest('button');
        expect(row.disabled).toBe(true);
        expect(row.textContent).toContain('недоступна');
        fireEvent.click(row);
        expect(onSelect).not.toHaveBeenCalled();
        expect(onRequireAuth).not.toHaveBeenCalled();
    });

    it('asks to sign in for a locked one-model version', () => {
        const lab = { id: 'x@lab', provider: 'external', stand_id: 'lab', stand_name: 'Лаб', llm_id: 'x', llm_name: 'x', requires_auth: true };
        const { open, onSelect, onRequireAuth } = setup({ models: [...PROD, lab] });
        open();
        fireEvent.click(screen.getByText('Лаб'));
        expect(onRequireAuth).toHaveBeenCalledTimes(1);
        expect(onSelect).not.toHaveBeenCalled();
    });

    it('resets to the list of versions after Escape', () => {
        const { open } = setup();
        open();
        fireEvent.click(screen.getByText('Менон 2 Fast'));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.querySelector('.model-dropdown-menu')).toBeNull();
        open();
        expect(document.querySelectorAll('.version-row')).toHaveLength(2);
    });

    it('names the built-in versions in English and keeps stand names', () => {
        setLanguage('en');
        const cag = { id: 'lite@cag', provider: 'external', stand_id: 'cag', stand_name: 'CAG', llm_id: 'lite', llm_name: 'lite' };
        const ragu = entry('gemma-4-12B-it@ragu', 'ragu', 'RAGU v3k', 'gemma-4-12B-it', 'Gemma 4 12B', { provider: 'external' });
        const { open, menu } = setup({ models: [...PROD, cag, ragu] });
        open();
        expect(menu().getByText('Version')).toBeTruthy();
        expect(menu().getByText('Meno 1 Fast')).toBeTruthy();
        expect(menu().getByText('Meno 2 Fast')).toBeTruthy();
        expect(menu().getByText('Meno 6.3 RAGU')).toBeTruthy();
        expect(menu().getByText('Legacy')).toBeTruthy();
        expect(menu().getByText('CAG')).toBeTruthy();
    });

    it('keeps OpenRouter models inside Менон 1 Fast', () => {
        const models = [
            { id: 'local', provider: 'vllm', display_name: 'Local' },
            { id: 'or/demo', provider: 'openrouter', featured: true, display_name: 'OR Demo' },
            { id: 'or/free', provider: 'openrouter', featured: false, display_name: 'OR Free' },
        ];
        const { open, menu } = setup({ models, selectedModel: 'local' });
        open();
        fireEvent.click(menu().getByText('Менон 1 Fast'));
        expect(menu().getByText('Другие модели')).toBeTruthy();
        expect(menu().getByText('OR Demo')).toBeTruthy();
        expect(menu().getByText('All free models (1)')).toBeTruthy();
    });

    it('returns to the versions when the open version disappears', () => {
        const { open, rerender, onSelect, onRequireAuth, onOpen } = setup();
        open();
        fireEvent.click(screen.getByText('Менон 2 Fast'));
        rerender(<VersionPicker models={V10} selectedModel="meno-lite" onSelect={onSelect} onRequireAuth={onRequireAuth} onOpen={onOpen} />);
        expect(document.querySelectorAll('.version-row')).toHaveLength(1);
        expect(document.querySelector('.version-back')).toBeNull();
    });

    it('labels a selection that is not listed, and an empty list', () => {
        const a = setup({ selectedModel: 'gone' });
        expect(a.container.querySelector('.model-dropdown-label').textContent).toBe('Модель');
        a.unmount();
        const b = setup({ models: [], selectedModel: '' });
        const trigger = b.container.querySelector('.model-dropdown-trigger');
        expect(trigger.className).toContain('no-models');
        expect(trigger.textContent).toContain('Нет доступных моделей');
    });

    it('focuses the same model in the version being opened', () => {
        const { open, menu } = setup({ selectedModel: 'gemma-4-12B-it' });
        open();
        fireEvent.click(menu().getByText('Менон 2 Fast'));
        expect(document.activeElement).toBe(menu().getByText('Gemma 4 12B').closest('button'));
    });

    it('labels an unreachable model without a time as just unreachable, in the UI language', () => {
        const down = (state) => ({ status: { state } });
        const ragu = [
            entry('a@ragu', 'ragu', 'RAGU', 'a', 'a'),
            entry('b@ragu', 'ragu', 'RAGU', 'b', 'b', down('unreachable')),
            entry('c@ragu', 'ragu', 'RAGU', 'c', 'c', down('rate_limited')),
        ];
        const { open, menu } = setup({ models: [...PROD, ...ragu] });
        open();
        fireEvent.click(menu().getByText('Менон 6.3 RAGU'));
        const b = menu().getByText('b').closest('button');
        const c = menu().getByText('c').closest('button');
        expect(b.querySelector('.model-item-state').textContent).toBe('недоступна');
        expect(b.title).toBe('недоступна');
        expect(c.querySelector('.model-item-state').textContent).toBe('перегружена');
        expect(document.querySelector('.model-dropdown-menu').textContent).not.toContain('null');
    });

    it('shows the model name and the check on a current one-model version', () => {
        const cag = { id: 'lite@cag', provider: 'external', stand_id: 'cag', stand_name: 'CAG', llm_id: 'lite', llm_name: 'meno-lite' };
        const { open, menu } = setup({ models: [...PROD, cag], selectedModel: 'lite@cag' });
        open();
        const row = menu().getByText('CAG').closest('button');
        expect(row.querySelector('.version-row-model').textContent).toBe('meno-lite');
        expect(row.querySelector('.model-item-check')).toBeTruthy();
    });

    it('stays on the versions when the open version drops out and comes back', () => {
        const { open, rerender, onSelect, onRequireAuth, onOpen } = setup();
        const props = { selectedModel: 'meno-lite', onSelect, onRequireAuth, onOpen };
        open();
        fireEvent.click(screen.getByText('Менон 2 Fast'));
        rerender(<VersionPicker models={V10} {...props} />);
        rerender(<VersionPicker models={PROD} {...props} />);
        expect(document.querySelector('.version-back')).toBeNull();
        expect(document.querySelectorAll('.version-row')).toHaveLength(2);
    });
});

describe('VersionPicker keyboard focus', () => {
    const trigger = () => document.querySelector('.model-dropdown-trigger');

    it('moves focus to the back control when no model of the version takes it', () => {
        const { open, menu } = setup();
        open();
        fireEvent.click(menu().getByText('Менон 1 Fast')); // the current version: no same-model rule
        expect(document.activeElement).toBe(document.querySelector('.version-back'));
    });

    it('moves focus to the back control when the version lacks the same model', () => {
        const ragu = [entry('x@ragu', 'ragu', 'RAGU', 'x', 'x'), entry('y@ragu', 'ragu', 'RAGU', 'y', 'y')];
        const { open, menu } = setup({ models: [...PROD, ...ragu] });
        open();
        fireEvent.click(menu().getByText('Менон 6.3 RAGU'));
        expect(document.activeElement).toBe(document.querySelector('.version-back'));
    });

    it('puts focus back on the row of the version just left', () => {
        const { open, menu } = setup();
        open();
        fireEvent.click(menu().getByText('Менон 2 Fast'));
        fireEvent.click(document.querySelector('.version-back'));
        expect(document.activeElement).toBe(menu().getByText('Менон 2 Fast').closest('button'));
    });

    it('returns focus to the trigger on Escape', () => {
        const { open, menu } = setup();
        open();
        fireEvent.click(menu().getByText('Менон 2 Fast'));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(trigger());
    });

    it('returns focus to the trigger after choosing a model', () => {
        const { open, menu } = setup();
        open();
        fireEvent.click(menu().getByText('Менон 2 Fast'));
        fireEvent.click(menu().getByText('Gemma 4 12B'));
        expect(document.activeElement).toBe(trigger());
    });

    it('returns focus to the trigger after choosing a one-model version', () => {
        const cag = { id: 'lite@cag', provider: 'external', stand_id: 'cag', stand_name: 'CAG', llm_id: 'lite', llm_name: 'lite' };
        const { open } = setup({ models: [...PROD, cag] });
        open();
        fireEvent.click(screen.getByText('CAG'));
        expect(document.activeElement).toBe(trigger());
    });

    it('returns focus to the trigger when the sign-in prompt opens', () => {
        const lab = { id: 'x@lab', provider: 'external', stand_id: 'lab', stand_name: 'Лаб', llm_id: 'x', llm_name: 'x', requires_auth: true };
        const { open, onRequireAuth } = setup({ models: [...PROD, lab] });
        open();
        fireEvent.click(screen.getByText('Лаб'));
        expect(onRequireAuth).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(trigger());
    });

    it('leaves focus where the user clicked on an outside click', () => {
        const { open } = setup();
        const outside = document.createElement('button');
        document.body.appendChild(outside);
        outside.focus();
        open();
        fireEvent.mouseDown(outside);
        expect(document.querySelector('.model-dropdown-menu')).toBeNull();
        expect(document.activeElement).toBe(outside);
        outside.remove();
    });
});

describe('VersionPicker accessible names', () => {
    it('uses the branded accessible name and says whether the menu is open', () => {
        const { open } = setup({ selectedModel: 'gemma-4-12B-it@menon-1.1' });
        const button = screen.getByRole('button', { name: 'Менон 2 Fast' });
        expect(button.getAttribute('aria-haspopup')).toBe('true');
        expect(button.getAttribute('aria-expanded')).toBe('false');
        const hint = document.getElementById(button.getAttribute('aria-describedby'));
        expect(hint.textContent).toBe('Версия Менона и модель, которые отвечают на ваши вопросы.');
        open();
        expect(button.getAttribute('aria-expanded')).toBe('true');
    });

    it('names the back control by the version it shows', () => {
        const { open, menu } = setup();
        open();
        fireEvent.click(menu().getByText('Менон 2 Fast'));
        const back = screen.getByRole('button', { name: 'Менон 2 Fast' });
        expect(back.className).toContain('version-back');
        expect(back.title).toBe('Назад к версиям');
    });
});

describe('VersionPicker stylesheet', () => {
    // jsdom does no layout, so guard the rules the two-line trigger depends on.
    it('makes the trigger label a flex container and stacks it on phones', () => {
        const label = css.match(/\.model-dropdown-label\s*\{[^}]*\}/)[0];
        expect(label).toMatch(/display:\s*flex/);
        const mobile = css.slice(css.indexOf('@media (max-width: 768px)'));
        expect(mobile).toMatch(/\.model-dropdown-label\s*\{[^}]*flex-direction:\s*column/);
    });

    it('keeps the open menu inside a phone screen and ellipsizes long names', () => {
        const mobile = css.slice(css.indexOf('@media (max-width: 768px)'));
        const menu = mobile.match(/\.model-dropdown \.model-dropdown-menu\s*\{[^}]*\}/)[0];
        expect(menu).toMatch(/position:\s*fixed/);
        expect(menu).toMatch(/left:\s*16px/);
        expect(menu).toMatch(/right:\s*16px/);
        for (const sel of ['\\.version-row-name', '\\.model-item-name']) {
            const rule = css.match(new RegExp(sel + '\\s*\\{[^}]*\\}'))[0];
            expect(rule).toMatch(/text-overflow:\s*ellipsis/);
            expect(rule).toMatch(/min-width:\s*0/);
        }
    });

    it('lets a long trigger label shrink instead of pushing the header buttons off screen', () => {
        // Every box between the header and the label must be allowed to shrink: the
        // controls column and the dropdown (min-width: 0), the Tooltip wrapper and the
        // trigger (max-width: 100%). Measured in Chrome at 900px with the sidebar open.
        const rule = (sel) => barCss.match(new RegExp(sel + '\\s*\\{[^}]*\\}'))[0];
        expect(rule('\\.settings-controls')).toMatch(/min-width:\s*0/);
        expect(rule('\\.model-dropdown')).toMatch(/min-width:\s*0/);
        expect(rule('\\.model-dropdown > \\.tooltip-wrap')).toMatch(/max-width:\s*100%/);
        expect(rule('\\.model-dropdown-trigger')).toMatch(/max-width:\s*100%/);
    });

    it('draws menu dividers in a theme colour and none right under a hint', () => {
        expect(barCss).not.toMatch(/--divider/);
        const group = barCss.match(/\.model-dropdown-group\s*\{[^}]*\}/)[0];
        expect(group).toMatch(/border-top:\s*1px solid var\(--border-color\)/);
        expect(barCss).toMatch(/\.model-dropdown-hint \+ \.model-dropdown-group\s*\{\s*border-top:\s*none/);
    });

    it('keeps one rule for the back control label', () => {
        expect(css.match(/\.version-back span\s*\{/g)).toHaveLength(1);
    });
});
