import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '../i18n.js';

function shuffled(phrases) {
  const copy = [...phrases];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Keep a shuffled queue per translation group in this tab.
// Draw on display, so a short stage never uses up a phrase.
const queues = new WeakMap();
function draw(phrases) {
  let queue = queues.get(phrases);
  if (!queue) {
    queue = shuffled(phrases);
    queues.set(phrases, queue);
  }
  const line = queue.shift();
  queue.push(line);
  return line;
}

// Start with the stage name. Alternate local colour and concrete updates.
function useVariation(options) {
  const [choice, setChoice] = useState(null);
  useEffect(() => {
    if (!options) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let turn = 0;
    const timer = setInterval(() => {
      if (reduce?.matches || document.hidden) return;
      const aside = turn % 4 === 0 && options.akadem ? options.akadem : options.campus;
      setChoice({ options, text: draw(turn % 2 ? options.work : aside) });
      turn++;
    }, 3600);
    return () => clearInterval(timer);
  }, [options]);

  // Events can arrive during a timer tick. Never carry a stale phrase into
  // another step, a different language, or a completed answer.
  return options && choice?.options === options ? choice.text : null;
}

// Both phrases keep their natural width. Only the chevron changes position,
// so an incoming line never runs into the old text box's clipping edge.
function useLabelTransition(text, summary) {
  const box = useRef(null);
  const last = useRef(null);
  useLayoutEffect(() => {
    const el = box.current;
    const before = last.current;
    const current = { text, time: performance.now() };
    last.current = current;
    if (!el?.animate || !before || before.text === text) return;

    const old = el.querySelector('.status-previous');
    const next = el.querySelector('.status-current');
    const arrow = summary && el.nextElementSibling;
    const interrupted = before.animations?.some(a => a.playState === 'running');
    // A completed event and the next started event can arrive a frame apart.
    // Continue from the more visible layer, skipping the unreadable in-between one.
    const outgoing = interrupted ? Number(getComputedStyle(old).opacity) : 0;
    const incoming = interrupted ? Number(getComputedStyle(next).opacity) : 1;
    const marker = interrupted && arrow ? getComputedStyle(arrow) : null;
    const shift = parseFloat(marker?.translate) || 0;
    const markerOpacity = marker ? Number(marker.opacity) : 1;
    before.animations?.forEach(a => a.cancel());
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ||
        (!interrupted && current.time - before.time < 90)) {
      delete old.dataset.label;
      return;
    }

    if (incoming >= outgoing || !old.dataset.label) old.dataset.label = before.text;
    const timing = { easing: 'cubic-bezier(.36, 0, .24, 1)', fill: 'backwards' };
    const dissolve = old.animate([
      { opacity: Math.max(outgoing, incoming), filter: 'blur(0)' },
      { opacity: 0, filter: 'blur(1.35px)' },
    ], { ...timing, duration: 380, easing: 'ease-in-out' });
    dissolve.onfinish = () => { if (last.current === current) delete old.dataset.label; };
    current.animations = [
      dissolve,
      next.animate([
        { opacity: 0, filter: 'blur(1.35px)' },
        { opacity: 1, filter: 'blur(0)' },
      ], { ...timing, delay: 135, duration: 425 }),
    ];

    if (arrow) {
      current.width = el.getBoundingClientRect().width;
      const start = interrupted && before.width != null ? before.width + shift : old.getBoundingClientRect().width;
      const delta = start - current.width;
      // Dim at the old edge and reappear at the new one. The arrow never
      // travels visibly across the letters or interferes with its rotation.
      if (Math.abs(delta) > 1) {
        const drift = Math.sign(delta) * Math.min(2, Math.abs(delta) / 2);
        current.animations.push(arrow.animate([
          { translate: delta + 'px', opacity: markerOpacity, easing: 'ease-in-out' },
          { translate: (delta - drift) + 'px', opacity: 0, offset: .37 },
          { translate: drift + 'px', opacity: 0, offset: .61, easing: 'ease-out' },
          { translate: '0px', opacity: 1 },
        ], { duration: 560 }));
      }
    }
  }, [text, summary]);
  return box;
}

// Only the collapsed disclosure rotates wording. The expanded timeline
// keeps the literal step visible. A final label stops the shimmer immediately.
export default function StatusLabel({ stage, label, summary = false }) {
  const { t } = useTranslation();
  const messages = t('stageProgress');
  const running = label == null;
  const known = running && Object.hasOwn(messages, stage);
  const base = label ?? (known ? messages[stage] : messages.waiting);
  const options = summary && known ? t('stageAlternatives')[stage] : null;
  const variation = useVariation(options);
  const text = variation ?? base;
  const box = useLabelTransition(text, summary);

  return (
    <span ref={box} className={running ? 'loading-phrase' : 'summary-label'}
      data-stage={known ? stage : undefined} role={running ? 'status' : undefined}
      aria-live={running ? 'polite' : undefined} aria-atomic={running || undefined}
      aria-label={running ? base : undefined}>
      <span className="status-previous" aria-hidden="true" />
      <span className={running ? 'status-current progress-text' : 'status-current'} aria-hidden={running || undefined}>{text}</span>
    </span>
  );
}
