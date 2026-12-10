import { describe, expect, it } from 'vitest';
import { describeArenaParticipant } from './arenaParticipants.js';

const t = (key) => ({ arenaMenoBrand: 'Менон', arenaUnknownModel: 'Модель не определена' }[key] ?? key);
const ragu = (version, model) => describeArenaParticipant({
    stand_id: 'ragu',
    stand_name: 'RAGU v6k3-r1',
    stand_version: version,
    model,
}, t, 'ru');

describe('arena participant labels', () => {
    it('labels the historical release and keeps its technical slug out of the label', () => {
        const row = ragu('nsu-ragu-v5k-2026-11-14', 'gemma-4-12B-it');
        expect(row).toMatchObject({ label: 'Менон 5 RAGU', model: 'Gemma 4 12B' });
        expect(row.releaseDate).toContain('2026');
    });

    it('distinguishes both Gemma variants on the same graph', () => {
        const models = ['gemma-4-12B-it', 'gemma-4-26B-A4B-it'].map(
            (model) => ragu('nsu-ragu-v6k3-r1-2026-11-20', model),
        );
        expect(models.map(({ label }) => label)).toEqual(['Менон 6.3 RAGU', 'Менон 6.3 RAGU']);
        expect(models.map(({ model }) => model)).toEqual(['Gemma 4 12B', 'Gemma 4 26B']);
    });

    it('keeps ambiguous historical version numbers and unconfirmed models out of the label', () => {
        expect(ragu('nsu-ragu-2026-11', 'meno-lite')).toEqual({
            label: 'Менон RAGU', model: 'meno-lite', releaseDate: null, unknownRaguVersion: true, corpus: null,
        });
        expect(ragu('unknown', 'unknown').model).toBe('Модель не определена');
    });

    it('shows the recorded Gemma 12B name in historical rows', () => {
        const history = { llm_verified: false, llm_name: 'unknown' };
        expect(describeArenaParticipant({
            ...history, stand_id: 'ragu', stand_version: 'nsu-ragu-v6k3-r1-2026-11-20', model: 'gemma-4-12B-it',
        }, t, 'ru')).toMatchObject({
            label: 'Менон 6.3 RAGU', model: 'Gemma 4 12B',
        });
        expect(describeArenaParticipant({
            ...history, stand_id: 'menon-1.1', model: 'gemma-4-12B-it@menon-1.1',
        }, t, 'ru')).toMatchObject({
            label: 'Менон 2 Fast', model: 'Gemma 4 12B',
        });
    });

    it('recognizes the verified original graph only on the archived meno-lite participant', () => {
        const archived = { stand_id: 'ragu', stand_version: 'nsu-ragu-2026-11', model: 'meno-lite', live: false };
        expect(describeArenaParticipant(archived, t, 'ru')).toMatchObject({
            label: 'Менон 1 RAGU', unknownRaguVersion: false, corpus: 'arenaOriginalNsuCorpus',
        });
        expect(describeArenaParticipant({ ...archived, model: 'other-model' }, t, 'ru').label).toBe('Менон RAGU');
    });
});
