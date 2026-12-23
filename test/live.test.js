import http from 'node:http';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchShow } from '../src/api.js';
import { setup } from './server/helpers.js';

let sources;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  sources = [];
  vi.stubGlobal('EventSource', class {
    static CLOSED = 2;
    readyState = 1;
    constructor() { sources.push(this); }
    close() { this.readyState = 2; }
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('verbindet die Belegung nach einer Fehlerantwort neu, aber nicht nach dem Verlassen', () => {
  const stop = watchShow(1, () => {});
  sources[0].onerror(); // Funkloch: der Browser versucht es selbst
  vi.advanceTimersByTime(60_000);
  expect(sources).toHaveLength(1);
  sources[0].readyState = 2; // 502 oder 429: der Browser gibt auf
  sources[0].onerror();
  vi.advanceTimersByTime(60_000);
  expect(sources).toHaveLength(2);
  sources[1].readyState = 2;
  sources[1].onerror();
  stop();
  vi.advanceTimersByTime(60_000);
  expect(sources).toHaveLength(2);
});

it('zählt Live-Verbindungen eines IPv6-Anschlusses zusammen', async () => {
  vi.useRealTimers();
  const { app } = await setup();
  await app.listen({ port: 0 });
  const open = (i) => new Promise((resolve) => {
    http.get({ port: app.server.address().port, host: '127.0.0.1', path: '/api/shows/1/live', agent: false, headers: { 'x-forwarded-for': `2001:db8::${i}` } }, (res) => res.once('data', (d) => resolve(String(d)))).on('error', () => {});
  });
  const first = await Promise.all(Array.from({ length: 30 }, (_, i) => open(i + 1)));
  expect(first.every((t) => t.startsWith('retry: 4000'))).toBe(true);
  expect(await open(99)).toMatch(/^retry: 60000/);
  await app.close();
});
