import { afterEach, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { act, render, fireEvent, cleanup } from '@testing-library/react';
import { ReasoningBlock } from './ReasoningBlock.jsx';
import { setLanguage, translateOnce } from '../i18n.js';

afterEach(() => { cleanup(); setLanguage('ru'); });

const RUNNING = [{ stage: 'retrieval', status: 'running' }];
const DONE = [{ stage: 'retrieval', status: 'complete', durationMs: 500 }];

describe('ReasoningBlock', () => {
  it('renders nothing without stages or reasoning', () => {
    const { container } = render(<ReasoningBlock stages={[]} summary={null} isStreaming={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('is collapsed by default and shows the shimmer phrase while running', () => {
    const { container } = render(<ReasoningBlock stages={RUNNING} summary={null} isStreaming={true} />);
    expect(container.querySelector('.agent-thinking-stages')).toBeNull(); // collapsed
    expect(container.querySelector('.loading-phrase')).not.toBeNull();    // shimmer in header
  });

  it('is collapsed by default when done (no shimmer)', () => {
    const summary = { totalMs: 500, stages: DONE };
    const { container } = render(<ReasoningBlock stages={DONE} summary={summary} isStreaming={false} />);
    expect(container.querySelector('.agent-thinking-stages')).toBeNull();
    expect(container.querySelector('.loading-phrase')).toBeNull();
  });

  it('expands to reveal stages when the header is clicked', () => {
    const summary = { totalMs: 500, stages: DONE };
    const { container } = render(<ReasoningBlock stages={DONE} summary={summary} isStreaming={false} />);
    fireEvent.click(container.querySelector('.agent-thinking-summary'));
    expect(container.querySelector('.agent-thinking-stages')).not.toBeNull();
  });

  it('shows no spinner when errored (bug B)', () => {
    const { container } = render(
      <ReasoningBlock stages={RUNNING} summary={null} agentError={true} isStreaming={false} />
    );
    expect(container.firstChild).not.toBeNull();
    expect(container.querySelector('.spinning')).toBeNull();
    expect(container.querySelector('.loading-phrase')).toBeNull();
  });

  it('renders a neutral interrupted header — stopped marker, no spinner, no "!"', () => {
    const { container, queryByText } = render(
      <ReasoningBlock stages={RUNNING} summary={null} interrupted={true} isStreaming={false} />
    );
    expect(container.querySelector('.agent-thinking-block.stopped')).not.toBeNull(); // positive marker unique to 'stopped'
    expect(container.querySelector('.spinning')).toBeNull();
    expect(container.querySelector('.loading-phrase')).toBeNull();
    expect(queryByText('!')).toBeNull();
  });
});

describe('ReasoningBlock — stage names', () => {
  it('never shows a raw i18n key for a stage it has no name for', () => {
    const stages = [{ stage: 'prepare', status: 'complete', durationMs: 10 }, { stage: 'some_new_stage', status: 'complete' }];
    const { container } = render(<ReasoningBlock stages={stages} summary={{ totalMs: 10 }} isStreaming={false} />);
    fireEvent.click(container.querySelector('.agent-thinking-summary'));
    expect(container.textContent).not.toMatch(/stage_/);
    expect(container.textContent).not.toMatch(/some_new_stage/);
  });

  it('keeps the running phrase on one line so the answer below does not jump', () => {
    const { container } = render(<ReasoningBlock stages={RUNNING} summary={null} isStreaming={true} />);
    expect(container.querySelector('.agent-thinking-summary .loading-phrase')).not.toBeNull();
    const css = readFileSync('src/components/ChatArea.css', 'utf-8');
    const rule = css.match(/\.agent-thinking-summary \.loading-phrase \{[^}]*\}/)[0];
    expect(rule).toMatch(/white-space:\s*nowrap/);
    expect(rule).toMatch(/text-overflow:\s*ellipsis/);
  });
});

// The person pressed stop (or the request failed) while a stage was running: that
// stage keeps status 'running' in the message forever, since no "completed" event
// will ever come for it.
describe('ReasoningBlock — an answer that ended early', () => {
  const CUT_AT_SEARCH = [
    { stage: 'query_rewrite', status: 'complete', durationMs: 300 },
    { stage: 'retrieval', status: 'running', durationMs: null },
  ];
  const open = (container) => fireEvent.click(container.querySelector('.agent-thinking-summary'));
  const row = (container, label) => [...container.querySelectorAll('.agent-stage-row')].find((r) => r.textContent.includes(label));

  it('spins nothing after a stop: the cut stage is static and marked, finished stages stay finished', () => {
    const { container } = render(<ReasoningBlock stages={CUT_AT_SEARCH} interrupted stoppedByUser isStreaming={false} />);
    open(container);
    expect(container.querySelector('.spinning')).toBeNull();
    expect(container.querySelector('.agent-stage-row.running')).toBeNull();
    const cut = row(container, 'Поиск по базе знаний');
    expect(cut.classList.contains('interrupted')).toBe(true);
    expect(cut.querySelector('.agent-stage-icon svg')).not.toBeNull(); // the stop mark
    expect(row(container, 'Переформулировка запроса').classList.contains('complete')).toBe(true);
  });

  it('spins nothing after a failure either', () => {
    // ChatArea passes a failure as `interrupted` without `stoppedByUser`.
    const { container } = render(<ReasoningBlock stages={CUT_AT_SEARCH} interrupted isStreaming={false} />);
    open(container);
    expect(container.querySelector('.spinning')).toBeNull();
    expect(row(container, 'Поиск по базе знаний').classList.contains('interrupted')).toBe(true);
  });

  it('says in its header that the answer was stopped, with the time it ran', () => {
    const { container } = render(<ReasoningBlock stages={CUT_AT_SEARCH} interrupted stoppedByUser isStreaming={false} />);
    expect(container.querySelector('.agent-thinking-summary').textContent).toBe('Остановлено · 0.3 с');
  });

  it('says it in English too', () => {
    setLanguage('en');
    const { container } = render(<ReasoningBlock stages={CUT_AT_SEARCH} interrupted stoppedByUser isStreaming={false} />);
    expect(container.querySelector('.agent-thinking-summary').textContent).toBe('Stopped · 0.3 s');
  });

  it('says just "Остановлено" when no stage had finished yet', () => {
    const stages = [{ stage: 'query_rewrite', status: 'running', durationMs: null }];
    const { container } = render(<ReasoningBlock stages={stages} interrupted stoppedByUser isStreaming={false} />);
    expect(container.querySelector('.agent-thinking-summary').textContent).toBe('Остановлено');
  });

  it('keeps the time header after a failure — the notice below says what went wrong', () => {
    const { container } = render(<ReasoningBlock stages={CUT_AT_SEARCH} interrupted isStreaming={false} />);
    expect(container.querySelector('.agent-thinking-summary').textContent).toBe('Обработка заняла 0.3 сек');
  });
});

describe('ReasoningBlock — a normally finished answer', () => {
  const FINISHED = [
    { stage: 'query_rewrite', status: 'complete', durationMs: 300 },
    { stage: 'generation', status: 'complete', durationMs: 3000 },
  ];

  it('keeps a single inline time disclosure with no completion icon', () => {
    const { container } = render(<ReasoningBlock stages={FINISHED} summary={{ totalMs: 4500 }} isStreaming={false} />);
    expect(container.querySelector('.agent-thinking-summary').textContent).toBe('Думал 4,5 с');
    expect(container.querySelector('.agent-thinking-block.complete')).not.toBeNull();
    fireEvent.click(container.querySelector('.agent-thinking-summary'));
    const rows = [...container.querySelectorAll('.agent-stage-row')];
    expect(rows.map((r) => r.className)).toEqual(['agent-stage-row complete', 'agent-stage-row complete']);
    expect(container.querySelector('.spinning')).toBeNull();
  });

  it('shows a stage whose end never came as finished once the answer is done', () => {
    const stages = [FINISHED[0], { stage: 'generation', status: 'running', durationMs: null }];
    const { container } = render(<ReasoningBlock stages={stages} summary={null} isStreaming={false} />);
    fireEvent.click(container.querySelector('.agent-thinking-summary'));
    expect(container.querySelector('.spinning')).toBeNull();
    expect([...container.querySelectorAll('.agent-stage-row')].every((r) => r.classList.contains('complete'))).toBe(true);
  });

  it('moves the shimmer to the current step without duplicating the status', () => {
    const stages = [FINISHED[0], { stage: 'generation', status: 'running', durationMs: null }];
    const { container } = render(<ReasoningBlock stages={stages} summary={null} isStreaming={true} />);
    fireEvent.click(container.querySelector('.agent-thinking-summary'));
    expect(container.querySelector('.spinning')).toBeNull();
    expect(container.querySelector('.agent-thinking-summary').textContent).toBe('Этапы ответа');
    expect(container.querySelectorAll('.progress-text')).toHaveLength(1);
    expect(container.querySelector('[aria-current="step"] .progress-text').textContent).toBe('Пишу ответ');
  });

  it('changes the phrase only when the active stage changes and preserves the header', () => {
    const { container, rerender } = render(<ReasoningBlock pending isStreaming />);
    const button = container.querySelector('button');
    expect(button.textContent).toBe('Думаю');
    expect(button.disabled).toBe(true);
    rerender(<ReasoningBlock pending stages={RUNNING} isStreaming />);
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Ищу в базе знаний');
    const text = button.querySelector('.progress-text');
    rerender(<ReasoningBlock pending stages={[...RUNNING]} isStreaming />);
    expect(button.querySelector('.progress-text')).toBe(text);
    rerender(<ReasoningBlock pending stages={[...DONE, { stage: 'rerank', status: 'running' }]} isStreaming />);
    expect(button.textContent).toBe('Отбираю самое полезное');
    rerender(<ReasoningBlock stages={DONE} summary={{ totalMs: 1800 }} />);
    expect(button.textContent).toBe('Думал 1,8 с');
    expect(button.querySelector('.progress-text')).toBeNull();
  });

  it('keeps an unknown active stage neutral in English', () => {
    setLanguage('en');
    const { getByRole } = render(<ReasoningBlock stages={[{stage:'new_step',status:'running'}]} isStreaming />);
    expect(getByRole('button').textContent).toBe('Thinking');
  });
});

describe('One-line progress on long stages', () => {
  const ranking = [{ stage: 'rerank', status: 'running' }];
  const advance = ms => act(() => { vi.advanceTimersByTime(ms); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('keeps the stage accessible, alternates wording and drops the old timer when the stage changes', () => {
    vi.useFakeTimers();
    const { getByRole, rerender, unmount } = render(<ReasoningBlock pending isStreaming stages={ranking} />);
    const button = getByRole('button');
    const phrases = translateOnce('stageAlternatives').rerank;
    advance(3599);
    expect(button.textContent).toBe('Отбираю самое полезное');
    advance(1);
    expect(phrases.akadem).toContain(button.textContent);
    expect(getByRole('status').getAttribute('aria-label')).toBe('Отбираю самое полезное');
    rerender(<ReasoningBlock pending isStreaming stages={[...ranking]} />);
    advance(3600);
    expect(phrases.work).toContain(button.textContent);
    advance(3600);
    expect(phrases.campus).toContain(button.textContent);
    advance(3000);
    rerender(<ReasoningBlock pending isStreaming stages={[{stage:'context_assembly',status:'running'}]} />);
    advance(700);
    expect(button.textContent).toBe('Собираю контекст');
    rerender(<ReasoningBlock stages={DONE} summary={{totalMs:15000}} />);
    advance(9000);
    expect(button.textContent).toBe('Думал 15 с');
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses all the local lines across successive answers before repeating one', () => {
    vi.useFakeTimers();
    const phrases = translateOnce('stageAlternatives').rerank.akadem;
    const seen = [];
    for (let i = 0; i < phrases.length; i++) {
      const { getByRole, unmount } = render(<ReasoningBlock pending isStreaming stages={ranking} />);
      advance(3600);
      seen.push(getByRole('button').textContent);
      unmount();
    }
    expect(new Set(seen)).toEqual(new Set(phrases));
  });

  it('keeps the expanded timeline literal and ignores optional motion when reduced', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({matches:true}));
    const { getByRole } = render(<ReasoningBlock pending isStreaming stages={ranking} />);
    advance(12000);
    expect(getByRole('button').textContent).toBe('Отбираю самое полезное');
    fireEvent.click(getByRole('button'));
    advance(12000);
    expect(getByRole('listitem').textContent).toBe('Отбираю самое полезное');
  });

  it.each(['ru','en'])('has a complete set of phrases for the six main stages in %s', lang => {
    setLanguage(lang);
    const extra = translateOnce('stageAlternatives');
    const base = translateOnce('stageProgress');
    for (const stage of ['query_rewrite','retrieval','fusion','rerank','context_assembly','generation']) {
      const lines = [base[stage], ...Object.values(extra[stage]).flat()];
      expect(lines.every(Boolean)).toBe(true);
      expect(new Set(lines).size).toBe(lines.length);
    }
  });
});

describe('ReasoningBlock — the real time an ended answer ran', () => {
  const CUT = [
    { stage: 'query_rewrite', status: 'complete', durationMs: 300 },
    { stage: 'generation', status: 'running', durationMs: null },
  ];
  const header = (container) => container.querySelector('.agent-thinking-summary').textContent;

  it('states the time from the request to the stop, not just the finished stages', () => {
    const { container } = render(<ReasoningBlock stages={CUT} interrupted stoppedByUser elapsedMs={4100} isStreaming={false} />);
    expect(header(container)).toBe('Остановлено · 4.1 с');
  });

  it('states the time to the failure for a failed answer', () => {
    const { container } = render(<ReasoningBlock stages={CUT} interrupted elapsedMs={4100} isStreaming={false} />);
    expect(header(container)).toBe('Обработка заняла 4.1 сек');
  });

  it('keeps the summary time of a finished answer', () => {
    const { container } = render(<ReasoningBlock stages={CUT} summary={{ totalMs: 4500 }} elapsedMs={9000} isStreaming={false} />);
    expect(header(container)).toBe('Думал 4,5 с');
  });
});

describe('ReasoningBlock — timeline', () => {
  it('places duration and optional details inside the matching step', () => {
    const stages = [
      { stage: 'retrieval', status: 'complete', durationMs: 800, detail: { chunks_found: 12 } },
      { stage: 'context_assembly', status: 'complete', durationMs: 1000, detail: { sources: 3 } },
      { stage: 'generation', status: 'running' },
    ];
    const { getByRole, getAllByRole } = render(<ReasoningBlock stages={stages} isStreaming />);
    fireEvent.click(getByRole('button'));
    expect(getByRole('list', { name: 'Этапы ответа' })).toBeTruthy();
    const rows = getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('12 фрагментов');
    expect(rows[0].querySelector('.agent-stage-duration').textContent).toBe('800 мс');
    expect(rows[1].textContent).toContain('3 источника');
    expect(rows[2].querySelector('.agent-stage-duration')).toBeNull();
    expect(rows[2].querySelector('.loading-phrase')).not.toBeNull();
  });

  it('localizes counts in the stage that reported them', () => {
    setLanguage('en');
    const stages = [{ stage: 'context_assembly', status: 'complete', detail: { sources: 1, context_tokens: 389 } }];
    const { getByRole } = render(<ReasoningBlock stages={stages} />);
    fireEvent.click(getByRole('button'));
    expect(getByRole('listitem').textContent).toContain('1 source · ≈389 tokens');
  });

  it('keeps a reasoning-only answer free of empty lists and markers', () => {
    const { getByRole, queryByRole, getByText } = render(<ReasoningBlock reasoning="Проверяю данные" />);
    fireEvent.click(getByRole('button'));
    expect(queryByRole('list')).toBeNull();
    expect(getByText('Проверяю данные')).toBeTruthy();
  });

  it('marks a stopped and a failed answer as such (a failure reaches the block as interrupted)', () => {
    const stages = [{ stage: 'retrieval', status: 'running' }];
    const { container, rerender } = render(<ReasoningBlock stages={stages} interrupted stoppedByUser isStreaming={false} />);
    expect(container.querySelector('.agent-thinking-block.stopped')).not.toBeNull();
    rerender(<ReasoningBlock stages={stages} interrupted isStreaming={false} />);
    expect(container.querySelector('.agent-thinking-block.stopped')).not.toBeNull();
  });
});

describe('Inline response duration', () => {
  it.each([
    [1200, 'Думал 1,2 с', 'Worked for 1.2s'],
    [88000, 'Думал 1 мин 28 с', 'Worked for 1m 28s'],
    [60000, 'Думал 1 мин', 'Worked for 1m'],
    [59998, 'Думал 1 мин', 'Worked for 1m'],
    [300, 'Думал 0,3 с', 'Worked for 0.3s'],
  ])('formats %i ms in both languages', (totalMs, ru, en) => {
    const props = { stages: DONE, summary: { totalMs } };
    const first = render(<ReasoningBlock {...props} />);
    expect(first.container.querySelector('button').textContent).toBe(ru);
    first.unmount();
    setLanguage('en');
    const second = render(<ReasoningBlock {...props} />);
    expect(second.container.querySelector('button').textContent).toBe(en);
  });

  it('opens in place with just a chevron and a matching control id', () => {
    const { container, getByRole } = render(<ReasoningBlock stages={DONE} summary={{ totalMs: 1200 }} />);
    const button = getByRole('button', { name: 'Думал 1,2 с' });
    expect(button.querySelectorAll('svg')).toHaveLength(1);
    expect(button.querySelector('.agent-thinking-chevron')).not.toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.expandable').id).toBe(button.getAttribute('aria-controls'));
    expect(container.querySelector('.agent-stage-duration').textContent).toBe('500 мс');
    expect(container.querySelector('.agent-stage-icon')).toBeNull();
  });

  it('does not invent a duration when none was recorded', () => {
    const { getByRole } = render(<ReasoningBlock stages={[{ stage:'prepare', status:'complete' }]} />);
    expect(getByRole('button', { name:'Этапы ответа' })).toBeTruthy();
  });
});
