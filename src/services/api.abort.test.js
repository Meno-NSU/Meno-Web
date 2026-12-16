import { afterEach, describe, it, expect, vi } from 'vitest';
import { abortErrorFor, ChatTimeoutError, ChatAbortedError, sendChatMessage } from './api.js';
import { RESPONSE_TIMEOUT_MS } from './chatWaitState.js';

const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });

describe('chat interruption logging', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function pendingChat(signal) {
    vi.stubGlobal('fetch', (_url, opts) => new Promise((_, reject) => {
      opts.signal.addEventListener('abort', () => reject(abortError()), { once: true });
    }));
    return sendChatMessage({ messages: [], modelId: 'm', stream: true, signal });
  }

  it('propagates Stop before the headers arrive without logging a network failure', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const controller = new AbortController();
    const request = pendingChat(controller.signal);
    controller.abort();
    await expect(request).rejects.toBeInstanceOf(ChatAbortedError);
    expect(errors).not.toHaveBeenCalled();
  });

  it('still reports a first-token timeout as an error', async () => {
    vi.useFakeTimers();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const request = pendingChat(new AbortController().signal);
    vi.advanceTimersByTime(RESPONSE_TIMEOUT_MS);
    await expect(request).rejects.toBeInstanceOf(ChatTimeoutError);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('ChatTimeoutError'));
  });

  it('still reports a fetch failure', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const network = new TypeError('offline');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(network));
    await expect(sendChatMessage({ messages: [], modelId: 'm' })).rejects.toBe(network);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('NETWORK/FETCH ERROR'));
  });
});

describe('abortErrorFor', () => {
  it('maps the 120s timeout to ChatTimeoutError', () => {
    const e = abortErrorFor({ timeoutFired: true, error: abortError(), modelId: 'm' });
    expect(e).toBeInstanceOf(ChatTimeoutError);
    expect(e.code).toBe('chat_timeout');
  });
  it('maps a user abort (no timeout) to ChatAbortedError', () => {
    const e = abortErrorFor({ timeoutFired: false, error: abortError(), modelId: 'm' });
    expect(e).toBeInstanceOf(ChatAbortedError);
    expect(e.code).toBe('user_stopped');
  });
  it('passes a genuine network error through unchanged', () => {
    const net = new TypeError('Failed to fetch');
    expect(abortErrorFor({ timeoutFired: false, error: net, modelId: 'm' })).toBe(net);
  });
});
