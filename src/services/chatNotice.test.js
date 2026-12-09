import { afterEach, describe, it, expect } from 'vitest';
import { buildErrorNotice, buildStopNotice, formatNotice } from './chatNotice.js';
import { setLanguage, translateOnce } from '../i18n.js';

afterEach(() => setLanguage('ru'));

describe('buildStopNotice', () => {
  it('is a neutral stopped descriptor', () => {
    expect(buildStopNotice()).toEqual({ kind: 'stopped', key: 'stopped' });
  });
});

describe('buildErrorNotice — descriptor per code', () => {
  it('chat_timeout with load → overloadWithLoad + {n}', () => {
    expect(buildErrorNotice({ code: 'chat_timeout' }, { load: { showLoad: true, count: 12 } }))
      .toEqual({ kind: 'error', key: 'overloadWithLoad', params: { n: 12 } });
  });
  it('chat_timeout without load → overloadBusy', () => {
    expect(buildErrorNotice({ code: 'chat_timeout' }, { load: { showLoad: false, count: 2 } }))
      .toEqual({ kind: 'error', key: 'overloadBusy' });
  });
  it('chat_timeout with no load object → overloadBusy', () => {
    expect(buildErrorNotice({ code: 'chat_timeout' })).toEqual({ kind: 'error', key: 'overloadBusy' });
  });
  it('model_unreachable → modelUnreachable', () => {
    expect(buildErrorNotice({ code: 'model_unreachable' })).toEqual({ kind: 'error', key: 'modelUnreachable' });
  });
  it('core_model_unavailable → coreModelUnavailable', () => {
    expect(buildErrorNotice({ code: 'core_model_unavailable' })).toEqual({ kind: 'error', key: 'coreModelUnavailable' });
  });
  it('model_rate_limited (no until) → modelRateLimited with placeholder params', () => {
    expect(buildErrorNotice({ code: 'model_rate_limited', until: null }))
      .toEqual({ kind: 'error', key: 'modelRateLimited', params: { hh: '??', mm: '??', mins: '?' } });
  });
  it.each([
    [{ code: 'stream_interrupted' }, 'streamInterrupted'],
    [{ code: 'transient_network' }, 'requestDeliveryFailed'],
    [{ code: 'transient_upstream_5xx' }, 'standUnavailable'],
    [{ code: 'service_unavailable' }, 'standUnavailable'],
    [{ httpStatus: 502 }, 'standUnavailable'],
    [{ code: 'transient_network', httpStatus: 503 }, 'standUnavailable'],
  ])('selects a specific notice for %j', (error, key) => {
    expect(buildErrorNotice(error)).toEqual({ kind: 'error', key });
  });
  it('unknown code → botUnavailable', () => {
    expect(buildErrorNotice({ code: 'whatever_else' })).toEqual({ kind: 'error', key: 'botUnavailable' });
  });
});

describe('formatNotice', () => {
  it('interpolates every param with an injected t', () => {
    const t = (k) => ({ overloadWithLoad: '~{n} in progress' }[k] || k);
    expect(formatNotice(t, { key: 'overloadWithLoad', params: { n: 12 } })).toBe('~12 in progress');
  });
  it('returns "" for a null notice', () => {
    expect(formatNotice((k) => k, null)).toBe('');
  });
  it('re-translates live when the language changes (real keys exist in ru & en)', () => {
    setLanguage('ru');
    expect(formatNotice(translateOnce, buildStopNotice())).toBe('Остановлено');
    setLanguage('en');
    expect(formatNotice(translateOnce, buildStopNotice())).toBe('Stopped');
  });
  it.each([
    ['streamInterrupted', 'Ответ не завершился. Попробуйте ещё раз.', 'The response did not finish. Please try again.'],
    ['requestDeliveryFailed', 'Не удалось получить ответ от сервиса. Попробуйте ещё раз.',
      'Could not get a response from the service. Please try again.'],
    ['standUnavailable', 'Стенд временно недоступен. Попробуйте чуть позже.',
      'The selected service is temporarily unavailable. Please try again later.'],
  ])('renders the released messages in both languages for %s', (key, russian, english) => {
    setLanguage('ru');
    expect(formatNotice(translateOnce, { key })).toBe(russian);
    setLanguage('en');
    expect(formatNotice(translateOnce, { key })).toBe(english);
  });
});

describe('the generic error text', () => {
  it('tells the person about technical works, nothing about the pipeline', () => {
    const text = formatNotice(translateOnce, buildErrorNotice(new Error('boom')));
    expect(text).toMatch(/технические работы/);
    expect(text).not.toMatch(/stage|RAG|бэкенд/i);
  });

  it('names no internals for an unavailable core model either', () => {
    const text = formatNotice(translateOnce, buildErrorNotice({ code: 'core_model_unavailable' }));
    expect(text).not.toMatch(/RAG|бэкенд|⚠/);
  });
});
