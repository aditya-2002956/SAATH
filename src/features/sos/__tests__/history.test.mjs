// Tests for reading the alert history. Needs no extra packages. Run with:
//   node --test src/features/sos/__tests__/history.test.mjs
// Uses the real Supabase client with a fake server: nothing goes online.
import { registerHooks } from 'node:module';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const row = (id, user_id, started_at, more) => ({
  id, user_id, status: 'resolved', started_at, ended_at: null, latitude: null, longitude: null, ...more,
});
const ROWS = [
  row('old', 'userA', '2026-12-01T08:00:00Z', { ended_at: '2026-12-01T08:10:00Z' }),
  row('theirs', 'userB', '2026-12-20T08:00:00Z'),
  row('new', 'userA', '2026-12-19T08:00:00Z', { status: 'active', latitude: 12.5, longitude: 77.5 }),
  row('middle', 'userA', '2026-12-10T08:00:00Z', { status: 'cancelled' }),
];
let server; // what the fake server answers
let requests = [];
// Has no RLS on purpose: it returns whatever the app asks for.
async function answer(url, options) {
  requests.push({ url: new URL(url), method: options.method });
  if (server === 'offline') throw new TypeError('Network request failed');
  if (server === 'silent') return new Promise(() => {});
  if (server === 'refuses') return Response.json({ code: '42501', message: 'permission denied' }, { status: 403 });
  const q = new URL(url).searchParams;
  const columns = q.get('select').split(',');
  const found = server
    .filter((r) => !q.has('user_id') || q.get('user_id') === `eq.${r.user_id}`)
    .map((r) => Object.fromEntries(columns.map((c) => [c, r[c]])));
  if (q.get('order') === 'started_at.desc') found.sort((a, b) => b.started_at.localeCompare(a.started_at));
  return Response.json(found.slice(0, Number(q.get('limit') ?? 1000)));
}
const supabase = (globalThis.__supabase = createClient('http://fake.invalid', 'fake-key', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: answer },
}));
let login;
let listener;
supabase.auth.getSession = async () => login;
supabase.auth.onAuthStateChange = (f) => {
  listener = f;
  return { data: { subscription: { unsubscribe: () => { listener = null; } } } };
};
const signedIn = (id) => ({ data: { session: { user: { id }, access_token: 'fake' } }, error: null });
const signedOut = { data: { session: null }, error: null };

registerHooks({
  resolve: (name, context, next) => {
    if (name === '../../lib/supabase') {
      return { url: 'data:text/javascript,export const supabase = globalThis.__supabase;', shortCircuit: true };
    }
    return next(name === './utils' ? './utils.js' : name, context);
  },
  load: (url, context, next) =>
    next(url, url.includes('/features/sos/') && url.endsWith('.js') ? { ...context, format: 'module' } : context),
});
const { loadHistory, onSignInChange, HISTORY_LIMIT } = await import('../historyService.js');
console.warn = () => {};
const run = async (who, says) => {
  [login, server, requests] = [who, says, []];
  return loadHistory();
};

test('own alerts only, newest first, with the columns the screen needs', async () => {
  const result = await run(signedIn('userA'), ROWS);
  assert.equal(result.kind, 'ok');
  assert.deepEqual(result.alerts.map((a) => a.id), ['new', 'middle', 'old']);
  assert.deepEqual(result.alerts[0], {
    id: 'new', status: 'active', started_at: '2026-12-19T08:00:00Z', ended_at: null, latitude: 12.5, longitude: 77.5,
  });
  assert.deepEqual(requests.map((r) => r.method), ['GET'], 'it only reads');
  assert.equal(requests[0].url.pathname, '/rest/v1/sos_alerts');
});

test('another user gets only their own', async () => {
  assert.deepEqual((await run(signedIn('userB'), ROWS)).alerts.map((a) => a.id), ['theirs']);
});

test('no alerts yet', async () => {
  assert.deepEqual(await run(signedIn('userC'), ROWS), { kind: 'ok', alerts: [] });
});

test('signed out: says so and asks the server for nothing', async () => {
  assert.deepEqual(await run(signedOut, ROWS), { kind: 'signed-out' });
  assert.equal(requests.length, 0);
});

test('failures are errors, never "no alerts" or "signed out"', async () => {
  assert.deepEqual(await run(signedIn('userA'), 'refuses'), { kind: 'error' });
  assert.deepEqual(await run({ data: { session: null }, error: new Error('offline') }, ROWS), { kind: 'error' });
});

test('no connection, or no answer: an error in the end', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  for (const says of ['offline', 'silent']) {
    const result = run(signedIn('userA'), says);
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setImmediate(r));
      mock.timers.tick(1000);
    }
    assert.deepEqual(await result, { kind: 'error' }, says);
  }
  mock.timers.reset();
});

test('very long history: only the newest ones', async () => {
  const many = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => row(`${i}`, 'userA', new Date(1.7e12 + i * 1000).toISOString()));
  const { alerts } = await run(signedIn('userA'), many);
  assert.deepEqual([alerts.length, alerts[0].id], [HISTORY_LIMIT, `${HISTORY_LIMIT + 4}`]);
});

test('tells about signing in and out, not about renewed logins; can be stopped', async () => {
  let calls = 0;
  const stop = onSignInChange(() => { calls++; });
  for (const event of ['INITIAL_SESSION', 'TOKEN_REFRESHED', 'SIGNED_OUT', 'SIGNED_IN']) listener(event);
  assert.equal(calls, 0, 'not inside the Supabase callback');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls, 2);
  stop();
  assert.equal(listener, null);
});
