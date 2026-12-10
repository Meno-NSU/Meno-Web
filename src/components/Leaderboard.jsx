import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, Trophy, Users, X } from './icons.jsx';
import { useTranslation } from '../i18n.js';
import { fetchContributorLeaderboard } from '../services/api.js';
import { describeArenaParticipant } from '../services/arenaParticipants.js';
import './Leaderboard.css';

// The contributor board is SEALED: `ContributorsTable` and `fetchContributorLeaderboard`
// are kept for a possible future, but there is no way in — no tab, no fetch, and the
// backend does not mount /v1/leaderboard either. It published nicknames and per-user
// activity to every visitor, which is распространение of personal data: art. 10.1 152-ФЗ
// requires its own separate consent, and the published Consent states that distribution
// is not part of it. Reviving it needs that consent plus matching Policy/Consent wording
// (see the legal package: G-9 / ИБ-22a) — flipping this flag alone is not enough.
const CONTRIBUTOR_BOARD_ENABLED = false;

function ParticipantInfo({ participant }) {
    const { t } = useTranslation();
    const id = useId();
    const anchor = useRef(null);
    const bubble = useRef(null);
    const [mode, setMode] = useState(null);
    const open = mode !== null;

    useLayoutEffect(() => {
        if (!open) return;
        const place = () => {
            const rect = anchor.current.getBoundingClientRect();
            const panel = bubble.current;
            const margin = 12;
            const left = Math.min(window.innerWidth - panel.offsetWidth - margin,
                Math.max(margin, rect.left + (rect.width - panel.offsetWidth) / 2));
            const top = rect.bottom + panel.offsetHeight + margin <= window.innerHeight
                ? rect.bottom : Math.max(margin, rect.top - panel.offsetHeight);
            panel.style.left = `${left}px`;
            panel.style.top = `${top}px`;
        };
        place();
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        return () => {
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
        };
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const dismiss = (event) => {
            if (!anchor.current?.contains(event.target) && !bubble.current?.contains(event.target)) setMode(null);
        };
        const escape = (event) => {
            if (event.key === 'Escape') setMode(null);
        };
        document.addEventListener('pointerdown', dismiss);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('pointerdown', dismiss);
            document.removeEventListener('keydown', escape);
        };
    }, [open]);

    const leave = (event) => {
        if (event.relatedTarget instanceof Node &&
            (anchor.current?.contains(event.relatedTarget) || bubble.current?.contains(event.relatedTarget))) return;
        setMode((current) => current === 'hover' ? null : current);
    };

    return (
        <>
            <button
                ref={anchor}
                className="setup-info"
                type="button"
                aria-label={t('arenaParticipantDetails')}
                aria-expanded={open}
                aria-controls={open ? id : undefined}
                onMouseEnter={() => setMode((current) => current ?? 'hover')}
                onMouseLeave={leave}
                onClick={() => setMode((current) => current === 'pinned' ? null : 'pinned')}
            >
                <Info size={16} aria-hidden="true" />
            </button>
            {open && createPortal(
                <div id={id} ref={bubble} className="setup-popup" role="region"
                    aria-label={t('arenaParticipantDetails')} onMouseLeave={leave}>
                    <span className="setup-popup-title">{participant.label}</span>
                    <dl>
                        <dt>{t('arenaParticipantModel')}</dt><dd>{participant.model}</dd>
                        {participant.corpus && <>
                            <dt>{t('arenaParticipantCorpus')}</dt><dd>{participant.corpus}</dd>
                        </>}
                        {participant.unknownRaguVersion && <>
                            <dt>{t('arenaParticipantVersion')}</dt><dd>{t('arenaVersionNotRecorded')}</dd>
                        </>}
                        {participant.releaseDate && <>
                            <dt>{t('arenaReleaseDate')}</dt><dd>{participant.releaseDate}</dd>
                        </>}
                    </dl>
                </div>,
                document.body,
            )}
        </>
    );
}

function ArenaTable({ data }) {
    const { t, lang } = useTranslation();
    return (
        <table className="leaderboard-table">
            <thead>
                <tr>
                    <th>{t('arenaRank')}</th>
                    <th>{t('arenaSetup')}</th>
                    <th>{t('arenaEloRating')}</th>
                    <th>{t('arenaWinRate')}</th>
                    <th>{t('arenaMatches')}</th>
                </tr>
            </thead>
            <tbody>
                {data.map((row, i) => {
                    const participant = describeArenaParticipant(row, t, lang);
                    return (
                    <tr key={JSON.stringify([row.model, row.knowledge_base])} className={i < 3 ? `rank-${i + 1}` : ''}>
                        <td className="rank-col" data-label={t('arenaRank')}>#{i + 1}</td>
                        <td data-label={t('arenaSetup')}>
                            <div className="setup-participant">
                                <span className="setup-name">{[participant.label, participant.model].filter(Boolean).join(' · ')}</span>
                                {(participant.releaseDate || participant.corpus || participant.unknownRaguVersion) && (
                                    <ParticipantInfo participant={participant} />
                                )}
                            </div>
                        </td>
                        <td className="elo-col" data-label={t('arenaEloRating')} style={{fontWeight: 'bold', color: 'var(--primary)'}}>{row.elo}</td>
                        <td data-label={t('arenaWinRate')}>{row.win_rate}%</td>
                        <td data-label={t('arenaMatches')}>{row.matches}</td>
                    </tr>
                    );
                })}
                {data.length === 0 && (
                    <tr>
                        <td colSpan="5" className="empty-row" style={{textAlign: 'center', padding: '2rem'}}>{t('arenaNoBattles')}</td>
                    </tr>
                )}
            </tbody>
        </table>
    );
}

function ContributorsTable({ data }) {
    const { t } = useTranslation();
    return (
        <table className="leaderboard-table">
            <thead>
                <tr>
                    <th>{t('arenaRank')}</th>
                    <th>{t('contribNickname')}</th>
                    <th>{t('contribQuestions')}</th>
                    <th>{t('contribVotes')}</th>
                    <th>{t('contribFeedback')}</th>
                    <th>{t('contribTotal')}</th>
                </tr>
            </thead>
            <tbody>
                {data.map((row, i) => (
                    <tr key={i} className={i < 3 ? `rank-${i + 1}` : ''}>
                        <td className="rank-col" data-label={t('arenaRank')}>#{i + 1}</td>
                        <td data-label={t('contribNickname')}>
                            <div className="setup-name">{row.nickname || t('contribAnonymous')}</div>
                        </td>
                        <td data-label={t('contribQuestions')}>{row.questions}</td>
                        <td data-label={t('contribVotes')}>{row.votes}</td>
                        <td data-label={t('contribFeedback')}>{row.feedback}</td>
                        <td className="elo-col" data-label={t('contribTotal')} style={{fontWeight: 'bold', color: 'var(--primary)'}}>{row.total}</td>
                    </tr>
                ))}
                {data.length === 0 && (
                    <tr>
                        <td colSpan="6" className="empty-row" style={{textAlign: 'center', padding: '2rem'}}>{t('contribEmpty')}</td>
                    </tr>
                )}
            </tbody>
        </table>
    );
}

export default function Leaderboard({ onClose }) {
    const { t } = useTranslation();
    const [tab, setTab] = useState('models');  // 'contributors' is unreachable while sealed
    const [arenaData, setArenaData] = useState(null);        // null = not loaded yet
    const [contribData, setContribData] = useState(null);
    const [loading, setLoading] = useState(true);

    // Lazy-load per tab; data is kept after the first fetch so switching
    // back and forth doesn't refetch.
    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            if (tab === 'models' && arenaData === null) {
                setLoading(true);
                try {
                    const res = await fetch('/v1/arena/leaderboard');
                    const json = await res.json();
                    if (!cancelled) setArenaData(json.data || []);
                } catch (e) {
                    console.error('Failed to fetch arena leaderboard', e);
                    if (!cancelled) setArenaData([]);
                } finally {
                    if (!cancelled) setLoading(false);
                }
            } else if (CONTRIBUTOR_BOARD_ENABLED && tab === 'contributors' && contribData === null) {
                setLoading(true);
                try {
                    const data = await fetchContributorLeaderboard();
                    if (!cancelled) setContribData(data);
                } catch (e) {
                    console.error('Failed to fetch contributor leaderboard', e);
                    if (!cancelled) setContribData([]);
                } finally {
                    if (!cancelled) setLoading(false);
                }
            } else {
                setLoading(false);
            }
        };
        load();
        return () => { cancelled = true; };
    }, [tab, arenaData, contribData]);

    const isContrib = CONTRIBUTOR_BOARD_ENABLED && tab === 'contributors';

    return (
        <div className="leaderboard-container">
            {onClose && (
                <button
                    className="leaderboard-close-btn"
                    onClick={onClose}
                    title={t('closeLeaderboard')}
                    aria-label={t('closeLeaderboard')}
                >
                    <X size={20} />
                </button>
            )}
            <div className="leaderboard-header">
                {isContrib ? <Users size={48} className="trophy-icon" /> : <Trophy size={48} className="trophy-icon" />}
                <h1>{isContrib ? t('contribLeaderboardTitle') : t('arenaLeaderboardTitle')}</h1>
                <p>{isContrib ? t('contribLeaderboardDesc') : t('arenaLeaderboardDesc')}</p>
            </div>

            {CONTRIBUTOR_BOARD_ENABLED && (
            <div className="leaderboard-tabs" role="tablist">
                <button
                    role="tab"
                    aria-selected={!isContrib}
                    className={`leaderboard-tab ${!isContrib ? 'active' : ''}`}
                    onClick={() => setTab('models')}
                    type="button"
                >
                    {t('leaderboardTabModels')}
                </button>
                <button
                    role="tab"
                    aria-selected={isContrib}
                    className={`leaderboard-tab ${isContrib ? 'active' : ''}`}
                    onClick={() => setTab('contributors')}
                    type="button"
                >
                    {t('leaderboardTabContributors')}
                </button>
            </div>
            )}

            {loading ? (
                <div className="leaderboard-loading">{t('arenaLoading')}</div>
            ) : (
                // Keyed by tab: switching remounts the wrapper and plays the
                // tableTabIn fade.
                <div className="table-wrapper" key={tab}>
                    {isContrib
                        ? <ContributorsTable data={contribData || []} />
                        : <ArenaTable data={arenaData || []} />}
                </div>
            )}
        </div>
    );
}
