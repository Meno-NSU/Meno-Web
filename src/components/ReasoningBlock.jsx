import { useId, useLayoutEffect, useRef, useState } from 'react';
import Expandable from './Expandable.jsx';
import StatusLabel from './StatusLabel.jsx';
import { durationText, totalDuration } from './timing.js';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChevronRight, Stop } from './icons.jsx';
import { useTranslation } from '../i18n.js';
import { deriveReasoningStatus, hasReasoningBlock, stageDisplayStatus } from './reasoning.js';

// Links from model output open in a new tab so they never navigate the SPA
// away mid-stream (kills arena rounds). `noreferrer` keeps referrer private.
const MARKDOWN_COMPONENTS = {
  // eslint-disable-next-line no-unused-vars
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
};

const pluralRules = { ru: new Intl.PluralRules('ru'), en: new Intl.PluralRules('en') };

function StageDetail({ detail, stage, lang, t }) {
  if (!detail || typeof detail !== 'object') return null;

  const lines = [];
  const units = t('stageDetails');
  const quantity = (n, forms) => {
    const form = pluralRules[lang].select(n);
    return `${n}\u00a0${forms[form] ?? forms.other}`;
  };

  if (stage === 'abbreviation_expansion' && detail.expanded && detail.expanded !== detail.original) {
    lines.push(detail.expanded);
  }
  if (stage === 'anaphora_resolution' && detail.resolved_query) {
    lines.push(detail.resolved_query);
  }
  if (stage === 'query_rewrite') {
    if (detail.resolved_coreferences) lines.push(`${units.query} · ${detail.resolved_coreferences}`);
    if (Array.isArray(detail.search_queries) && detail.search_queries.length > 0) {
      detail.search_queries.forEach((q, i) => lines.push(`  ${i + 1}. ${q}`));
    }
  }
  if (stage === 'retrieval') {
    const parts = [];
    if (detail.chunks_found != null) parts.push(quantity(detail.chunks_found, units.chunks));
    if (detail.multilingual) parts.push(`multilingual: ${detail.multilingual}`);
    if (detail.russian) parts.push(`russian: ${detail.russian}`);
    if (detail.bm25) parts.push(`BM25: ${detail.bm25}`);
    if (parts.length) lines.push(parts.join(' · '));
  }
  if (stage === 'fusion' && detail.candidates != null) {
    lines.push(quantity(detail.candidates, units.candidates));
  }
  if (stage === 'rerank' && detail.kept != null) {
    lines.push(units.kept.replace('{kept}', detail.kept).replace('{total}', detail.candidates ?? '?'));
  }
  if (stage === 'context_assembly') {
    const parts = [];
    if (detail.sources != null) parts.push(quantity(detail.sources, units.sources));
    if (detail.context_tokens != null) parts.push(`≈${quantity(detail.context_tokens, units.tokens)}`);
    if (parts.length) lines.push(parts.join(' · '));
  }

  if (lines.length === 0) return null;

  return (
    <div className="agent-stage-detail-block">
      {lines.map((line, i) => (
        <div key={i} className="agent-stage-detail-line">{line}</div>
      ))}
    </div>
  );
}

// A stage's name in the UI language; a stage this build has no name for (a new
// backend stage) gets a generic one instead of its raw key.
function stageLabel(t, stage) {
  const key = `stage_${stage}`;
  const label = t(key);
  return label && label !== key ? label : t('stage_other');
}

function Stage({ entry, lang, t }) {
  const { status, stage, durationMs, detail } = entry;
  const duration = durationText(durationMs, lang, true);
  return (
    <li className={`agent-stage-row ${status}`} aria-current={status === 'running' ? 'step' : undefined}>
      {status !== 'complete' && status !== 'running' && (
        <span className="agent-stage-icon" aria-hidden="true">
          {status === 'interrupted' ? <Stop size={13} /> : status === 'failed' ? '!' : '–'}
        </span>
      )}
      <span className="agent-stage-label">
        <StatusLabel stage={stage} label={status === 'running' ? null : stageLabel(t, stage)} />
      </span>
      {duration && <span className="agent-stage-duration">{duration}</span>}
      {status === 'complete' && <StageDetail detail={detail} stage={stage} lang={lang} t={t} />}
    </li>
  );
}

// One collapsible disclosure per assistant message: pipeline stages + model
// reasoning, collapsed by default in every state. Running shows the shimmer
// phrase as the header, then moves it to the active step when expanded.
// `pending`: the request is out and nothing has come back yet. The header shows the
// waiting phrase already, so the first stage fills the same header instead of a
// separate placeholder giving way to it (the answer jumped by the difference).
// `interrupted`: the answer ended early (stopped or failed); `stoppedByUser`: it was
// the person's stop, which the header then states itself; `elapsedMs`: how long it
// ran up to that end (see endedAfterMs), when known.
export function ReasoningBlock({ stages = [], summary = null, agentError = false, isStreaming = false, reasoning = '', interrupted = false, stoppedByUser = false, elapsedMs = null, pending = false }) {
  const [isOpen, setOpen] = useState(false);
  const { t, lang } = useTranslation();
  const panelId = useId();
  const panel = useRef(null);
  const timeline = useRef(null);
  const lastStepStatus = stages.at(-1)?.status;

  // Scroll with the expanding edge. A single scroll before expansion is
  // clamped to the old list height, hiding the last rows behind the composer.
  useLayoutEffect(() => {
    if (!isOpen) {
      timeline.current = null;
      return;
    }
    const box = panel.current?.closest('.expandable');
    const list = box?.closest('.chat-messages');
    if (!list) return;
    // A completed step can gain a duration and several lines of detail at
    // the same time as the next row arrives. Reveal the new height once.
    const steps = panel.current.querySelector('.agent-stage-list');
    const previous = timeline.current;
    if (steps) {
      const from = previous?.motion?.playState === 'running'
        ? steps.getBoundingClientRect().height : previous?.height;
      previous?.motion?.cancel();
      const height = steps.getBoundingClientRect().height;
      timeline.current = { height };
      if (from && height !== from && steps.animate &&
          !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
        timeline.current.motion = steps.animate([
          { height: from + 'px' }, { height: height + 'px' },
        ], { duration: 420, easing: 'cubic-bezier(.32, 0, .18, 1)' });
      }
    }
    let frame;
    const reveal = () => {
      const viewport = list.getBoundingClientRect();
      const bounds = box.getBoundingClientRect();
      const overflow = bounds.bottom + 12 - viewport.bottom;
      const room = bounds.top - viewport.top - 52;
      if (overflow > 0 && room > 0 && bounds.top < viewport.bottom) {
        list.scrollBy({ top: Math.min(overflow, room), behavior: 'instant' });
      }
      if (timeline.current?.motion?.playState === 'running' ||
          box.getAnimations?.().some(a => a.playState === 'running')) {
        frame = requestAnimationFrame(reveal);
      }
    };
    frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
  }, [isOpen, stages.length, lastStepStatus]);

  const hasReasoning = !!(reasoning && reasoning.trim());
  if (!hasReasoningBlock({ stages, reasoning, pending, isStreaming })) return null;

  const status = deriveReasoningStatus({ summary, agentError, isStreaming, interrupted: interrupted || stoppedByUser });
  const duration = totalDuration(summary, stages);
  const totalMs = duration ?? 0;
  const time = durationText(duration, lang);
  // Finish or interrupt any open stage when the response ends.
  const shownStages = stages.map((s) => {
    const shown = stageDisplayStatus(s.status, status);
    return shown === s.status ? s : { ...s, status: shown };
  });

  const canExpand = hasReasoning || shownStages.length > 0;
  const currentStage = shownStages.findLast(s => s.status === 'running')?.stage;
  let header;
  let icon;
  if (status === 'running') {
    header = isOpen ? t('timingSteps') : null;
  } else if (status === 'stopped') {
    // Calm, factual: no "!" and no lingering "processing…". A stop by the person is
    // stated here, once, with how long it ran (ChatArea then drops the notice's own
    // "Остановлено" and keeps only its Retry). A failure keeps the time; its notice
    // below says what went wrong. The time is the real one up to the end when the
    // message recorded it, else (older saved messages) the finished stages' time.
    const ranMs = elapsedMs ?? totalMs;
    const time = (ranMs / 1000).toFixed(1);
    let text = t('agentThoughtFor').replace('{time}', time);
    if (stoppedByUser) text = ranMs > 0 ? t('agentStoppedAfter').replace('{time}', time) : t('stopped');
    header = text;
    icon = <Stop size={14} className="agent-thinking-icon" style={{ color: 'var(--text-tertiary)' }} />;
  } else if (status === 'errored') {
    header = t('agentProcessing');
    icon = <span className="agent-thinking-icon" style={{ color: 'var(--danger)' }}>!</span>;
  } else {
    header = time ? t('timingDone').replace('{time}', time) : t('timingSteps');
  }

  return (
    <div className={`agent-thinking-block ${status === 'done' ? 'complete' : status}${isOpen ? ' open' : ''}`}>
      <button
        className="agent-thinking-summary"
        type="button"
        disabled={!canExpand}
        aria-expanded={canExpand ? isOpen : undefined}
        aria-controls={canExpand ? panelId : undefined}
        onClick={() => setOpen(prev => !prev)}
      >
        {icon}
        <StatusLabel summary label={header} stage={currentStage ?? (pending ? undefined : 'generation')} />
        {canExpand && <ChevronRight size={15} className="agent-thinking-chevron" />}
      </button>
      <Expandable open={isOpen} id={panelId}>
        <div ref={panel} className="agent-thinking-stages">
          {shownStages.length > 0 && (
            <ol className="agent-stage-list" role="list" aria-label={t('timingSteps')}>
              {shownStages.map((entry, i) => (
                <Stage key={i} entry={entry} lang={lang} t={t} />
              ))}
            </ol>
          )}
          {hasReasoning && (
            <div className="agent-thinking-content">
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                {reasoning}
              </ReactMarkdown>
            </div>
          )}
        </div>
      </Expandable>
    </div>
  );
}
