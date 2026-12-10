import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Leaderboard from './Leaderboard.jsx';

beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue({
        json: () => Promise.resolve({
            data: [{ model: 'm1', knowledge_base: 'kb', elo: 1500, win_rate: 60, matches: 5 }],
        }),
    });
});

afterEach(() => {
    delete globalThis.fetch;
});

describe('Leaderboard', () => {
    it('shows the arena table', async () => {
        render(<Leaderboard />);
        await waitFor(() => expect(screen.getByText('m1')).toBeTruthy());
        expect(globalThis.fetch).toHaveBeenCalledWith('/v1/arena/leaderboard');
    });

    it('renders the empty state when there are no battles', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({ json: () => Promise.resolve({ data: [] }) });
        render(<Leaderboard />);
        await waitFor(() => expect(screen.getByText(/no battles|битв пока не было/i)).toBeTruthy());
    });

    // The contributor board published nicknames and per-user activity to every visitor.
    // It was removed; nothing may reintroduce a per-user tab or endpoint here.
    it('has no contributors tab and never calls a per-user endpoint', async () => {
        render(<Leaderboard />);
        await waitFor(() => expect(screen.getByText('m1')).toBeTruthy());
        expect(screen.queryByText(/contributors|участники/i)).toBeNull();
        expect(screen.queryByRole('tablist')).toBeNull();
        for (const [url] of globalThis.fetch.mock.calls) {
            expect(url).not.toMatch(/\/v1\/leaderboard/);
        }
    });

    it('names rows by version and model, built-ins localized', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({ json: () => Promise.resolve({ data: [
            { model: 'gemma-4-12B-it', knowledge_base: 'nsu-kb', stand_id: 'menon-1.0', stand_name: 'Менон 1.0', stand_version: null, llm_name: 'Gemma 4 12B', elo: 1500, win_rate: 50, matches: 3 },
            { model: 'meno-lite@ragu', knowledge_base: 'nsu-ragu', stand_id: 'ragu', stand_name: 'RAGU', stand_version: 'v1', llm_name: 'meno-lite', elo: 1400, win_rate: 40, matches: 3 },
        ] }) });
        render(<Leaderboard />);
        await waitFor(() => expect(screen.getByText('Менон 1 Fast · Gemma 4 12B')).toBeTruthy());
        expect(screen.getByText('Менон RAGU · meno-lite')).toBeTruthy();
        expect(screen.queryByText('nsu-ragu')).toBeNull();
        expect(screen.queryByText('v1')).toBeNull();
    });

    it('distinguishes model and graph release without showing internal IDs', async () => {
        const old = 'nsu-ragu-v5k-2026-11-14';
        const current = 'nsu-ragu-v6k3-r1-model-id-2026-11-20';
        const row = (version, model) => ({
            model, knowledge_base: `ragu@${version}`, stand_id: 'ragu', stand_name: 'RAGU',
            stand_version: version, elo: 1, win_rate: 1, matches: 1,
        });
        globalThis.fetch = vi.fn().mockResolvedValue({ json: () => Promise.resolve({ data: [
            row(old, 'gemma-4-12B-it'), row(current, 'gemma-4-12B-it'), row(current, 'gemma-4-26B-A4B-it'),
        ] }) });
        render(<Leaderboard />);
        await waitFor(() => expect(screen.getByText('Менон 5 RAGU · Gemma 4 12B')).toBeTruthy());
        expect(screen.getByText('Менон 6.3 RAGU · Gemma 4 12B')).toBeTruthy();
        expect(screen.getByText('Менон 6.3 RAGU · Gemma 4 26B')).toBeTruthy();
        expect(screen.queryByText(old)).toBeNull();
        expect(screen.queryByText(current)).toBeNull();
        expect(screen.getAllByLabelText('Сведения об участнике')).toHaveLength(3);
    });

    it('opens the archived participant information outside the table, by hover or tap', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({ json: () => Promise.resolve({ data: [
            { model: 'meno-lite', stand_id: 'ragu', stand_version: 'nsu-ragu-2026-11', live: false, elo: 1, win_rate: 1, matches: 1 },
        ] }) });
        render(<Leaderboard />);
        const button = await screen.findByRole('button', { name: 'Сведения об участнике' });
        expect(screen.getByText('Менон 1 RAGU · meno-lite')).toBeTruthy();
        const info = () => screen.queryByRole('region', { name: 'Сведения об участнике' });
        expect(info()).toBeNull();
        fireEvent.mouseEnter(button);
        expect(info().closest('table')).toBeNull();
        expect(within(info()).getByText('Первая версия корпуса НГУ')).toBeTruthy();
        expect(screen.queryByText('nsu-ragu-2026-11')).toBeNull();
        fireEvent.mouseLeave(button);
        expect(info()).toBeNull();
        fireEvent.click(button);
        expect(button.getAttribute('aria-expanded')).toBe('true');
        fireEvent.keyDown(button, { key: 'Escape' });
        expect(info()).toBeNull();
    });

    it('never shows knowledge_base for rows with the stand fields', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({ json: () => Promise.resolve({ data: [
            { model: 'x', stand_id: 'ragu', stand_name: 'RAGU', llm_name: 'meno-lite', knowledge_base: 'new-kb', elo: 1, win_rate: 1, matches: 1 },
        ] }) });
        render(<Leaderboard />);
        await waitFor(() => expect(screen.getByText('Менон RAGU · meno-lite')).toBeTruthy());
        expect(screen.queryByText('new-kb')).toBeNull();
    });

    it('falls back to row.model for rows without the stand fields', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({ json: () => Promise.resolve({ data: [
            { model: 'old-model', knowledge_base: 'old-kb', elo: 1500, win_rate: 50, matches: 2 },
        ] }) });
        render(<Leaderboard />);
        await waitFor(() => expect(screen.getByText('old-model')).toBeTruthy());
        expect(screen.queryByText('old-kb')).toBeNull();
    });
});
