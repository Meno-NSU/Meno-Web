import { describeEntry, MENON_10, MENON_11, versionName } from './versions.js';

const raguBuild = /^(?:nsu-ragu-|RAGU )v(\d+)k(\d+)?(?:-r(\d+))?(?:-model-id)?(?:-\d{4}-\d{2}-\d{2})?$/;
const buildDate = /(?:^|-)(\d{4}-\d{2}-\d{2})$/;
const llmNames = new Map([
    ['gemma-4-12B-it', 'Gemma 4 12B'],
    ['gemma-4-26B-A4B-it', 'Gemma 4 26B'],
]);
const fastVersions = new Map([[MENON_10, 1], [MENON_11, 2]]);
// The stopped container for this arena participant used the original nsu-v1 graph.
// The generic manifest version was a default and could be reused by other builds.
const archivedRagu = new Map([['nsu-ragu-2026-11:meno-lite', { number: '1', corpus: 'arenaOriginalNsuCorpus' }]]);

export function describeArenaParticipant(row, t, language) {
    const entry = describeEntry({
        id: row.model,
        stand_id: row.stand_id,
        stand_name: row.stand_name,
        llm_name: row.llm_name,
    });
    const version = row.stand_version || '';
    const ragu = entry.standId === 'ragu';
    const build = ragu ? (version || entry.standName).match(raguBuild) : null;
    const archive = ragu && row.live === false ? archivedRagu.get(`${version}:${row.model}`) : null;
    const buildNumber = build ? [build[1], build[2], Number(build[3]) > 1 && build[3]].filter(Boolean).join('.') : archive?.number;
    const fast = fastVersions.get(entry.standId);
    const standLabel = ragu
        ? [t('arenaMenoBrand'), buildNumber, 'RAGU'].filter(Boolean).join(' ')
        : fast ? `${t('arenaMenoBrand')} ${fast} Fast` : versionName(entry, t);
    const label = row.stand_id ? standLabel : null;
    const recordedName = row.llm_verified === false ? llmNames.get(row.model.split('@', 1)[0]) : undefined;
    const model = recordedName ?? llmNames.get(entry.llmName) ?? entry.llmName;
    const isoDate = ragu ? version.match(buildDate)?.[1] : null;
    const date = isoDate ? new Date(`${isoDate}T00:00:00Z`) : null;
    const releaseDate = date && !Number.isNaN(date.getTime())
        ? new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
        : null;
    return {
        label,
        model: model === 'unknown' ? t('arenaUnknownModel') : model,
        releaseDate,
        unknownRaguVersion: ragu && !buildNumber,
        corpus: archive ? t(archive.corpus) : null,
    };
}
