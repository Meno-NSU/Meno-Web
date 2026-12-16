import { vi as streamProbe } from 'vitest';
import { sendChatMessage as sendStreamingProbe } from './api.js';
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
  it.each([
    [{ code: 'overloaded' }, 'serviceOverloaded'],
    [{ code: 'transient_timeout' }, 'responseTimedOut'],
    [{ code: 'graph_search_timeout' }, 'responseTimedOut'],
    [{ httpStatus: 504 }, 'responseTimedOut'],
    [{ code: 'stream_interrupted' }, 'streamInterrupted'],
    [{ code: 'transient_network' }, 'requestDeliveryFailed'],
    [{ code: 'transient_upstream_5xx' }, 'standUnavailable'],
    [{ code: 'service_unavailable' }, 'standUnavailable'],
    [{ httpStatus: 502 }, 'standUnavailable'],
    [{ code: 'transient_network', httpStatus: 503 }, 'standUnavailable'],
    [{ code: 'generation_truncated' }, 'answerTruncated'],
  ])('uses a specific notice for %j', (error, key) => {
    expect(buildErrorNotice(error)).toEqual({ kind: 'error', key });
    for (const lang of ['ru', 'en']) {
      setLanguage(lang);
      expect(formatNotice(translateOnce, buildErrorNotice(error))).not.toBe(key);
    }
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
});

describe('the generic error text', () => {
  it('describes a failed answer without inventing maintenance', () => {
    const text = formatNotice(translateOnce, buildErrorNotice(new Error('boom')));
    expect(text).toMatch(/не удалось завершить ответ/i);
    expect(text).not.toMatch(/технические работы|stage|RAG|бэкенд/i);
  });

  it('names no internals for an unavailable core model either', () => {
    const text = formatNotice(translateOnce, buildErrorNotice({ code: 'core_model_unavailable' }));
    expect(text).not.toMatch(/RAG|бэкенд|⚠/);
  });
});


it('shows distinct Russian copy for a server failure and an unfinished response', () => {
  setLanguage('ru');
  expect(formatNotice(translateOnce, buildErrorNotice({ httpStatus: 502 })))
    .toBe('Стенд временно недоступен. Попробуйте чуть позже.');
  expect(formatNotice(translateOnce, buildErrorNotice({ code: 'stream_interrupted' })))
    .toBe('Ответ не завершился. Попробуйте ещё раз.');
});

it.each([
  [502, 'upstream unavailable', 'standUnavailable'],
  [200, 'data: {"error":{"code":"transient_upstream_5xx","message":"Pool unavailable"}}\n\ndata: [DONE]\n\n', 'standUnavailable'],
  [200, 'data: {"choices":[{"delta":{"content":"Часть ответа"},"finish_reason":null}]}\n\n', 'streamInterrupted'],
])('routes a real parser failure (HTTP %s) to the matching notice', async (status, body, key) => {
  streamProbe.stubGlobal('fetch', streamProbe.fn(async () => new Response(body, {
    status, headers: { 'Content-Type': status === 200 ? 'text/event-stream' : 'text/plain' },
  })));
  try {
    const response = sendStreamingProbe({
      messages: [{ role: 'user', content: 'Тест' }],
      modelId: 'gemma-4-12B-it@ragu', stream: true, onEvent: () => {},
    }).then(() => null, buildErrorNotice);
    await expect(response).resolves.toMatchObject({ kind: 'error', key });
  } finally {
    streamProbe.unstubAllGlobals();
  }
});
