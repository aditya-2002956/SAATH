// Regression tests for the SOS flow. Needs no extra packages. Run with:
//   node --test --test-force-exit src/features/sos/__tests__/sosFlow.test.mjs
// Phone storage, SMS, location and Supabase are all fakes: nothing real is
// read, sent or called. Each boot() is one app start with its own copy of the
// real SOS modules; kill() stops an app start for good, like closing the app.
import { registerHooks } from 'node:module';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const worlds = (globalThis.__sosWorlds = []);
const stubs = {
  react: 'export const useSyncExternalStore = (sub, get) => get(); export const useEffect = (f) => { f(); };',
  'react-native': 'export const { Alert, AppState } = w;',
  '@react-native-async-storage/async-storage': 'export default w.storage;',
  'expo-sms': 'export const { isAvailableAsync, sendSMSAsync } = w.sms;',
  'expo-location':
    'export const Accuracy = {}; export const { requestForegroundPermissionsAsync, getForegroundPermissionsAsync, getCurrentPositionAsync, getLastKnownPositionAsync, watchPositionAsync } = w.location;',
  '../../lib/supabase': 'export const supabase = w.supabase;',
};
registerHooks({
  resolve(name, context, next) {
    const world = context.parentURL?.match(/[?&]w=(\d+)/)?.[1] ?? name.match(/\?w=(\d+)/)?.[1];
    if (world === undefined) return next(name, context);
    if (stubs[name]) return { url: `sosstub:${encodeURIComponent(name)}?w=${world}`, shortCircuit: true };
    const file = name.split('?')[0].replace(/(\.js)?$/, '.js');
    return { url: `${new URL(file, context.parentURL.split('?')[0])}?w=${world}`, format: 'module', shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith('sosstub:')) return next(url, context);
    const [, name, world] = url.match(/^sosstub:(.*)\?w=(\d+)$/);
    const source = `const w = globalThis.__sosWorlds[${world}]; ${stubs[decodeURIComponent(name)]}`;
    return { format: 'module', source, shortCircuit: true };
  },
});
console.warn = console.error = () => {};

const ACTIVE = 'saath.activeAlert';
const CONTACTS = 'saath.contacts';
const ASHA = { id: '1', name: 'Asha', phone: '0000000000' };
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const never = () => new Promise(() => {});

async function boot({ from, contacts = [ASHA], setup } = {}) {
  const w = {
    store: new Map(from?.store), db: new Map(from?.db), points: [...(from?.points ?? [])], auth: [],
    opened: [], popups: [], watching: 0, asked: 0, dead: false, permission: 'granted', user: 'userA',
    read: async () => {}, write: async () => {}, ask: async () => {}, gps: async () => {},
    compose: async () => ({ result: 'unknown' }), smsAvailable: true, appState: [],
  };
  if (!from && contacts) w.store.set(CONTACTS, JSON.stringify(contacts));
  const alive = () => (w.dead ? never() : undefined);
  const write = async (key, change) => { await w.write(key); await alive(); change(); };
  w.Alert = { alert: (title) => { w.popups.push(title); } };
  w.AppState = { addEventListener: (_, f) => { w.appState.push(f); } };
  w.storage = {
    getItem: async (k) => { const v = w.store.get(k) ?? null; await w.read(k); await alive(); return v; },
    setItem: (k, v) => write(k, () => w.store.set(k, v)),
    multiSet: (pairs) => write(pairs[0][0], () => pairs.forEach(([k, v]) => w.store.set(k, v))),
    removeItem: (k) => write(k, () => w.store.delete(k)),
    getAllKeys: async () => { await w.read('*'); await alive(); return [...w.store.keys()]; },
  };
  w.sms = {
    isAvailableAsync: async () => w.smsAvailable,
    sendSMSAsync: async (to, text) => { await alive(); w.opened.push({ to, text }); return w.compose(); },
  };
  w.location = {
    requestForegroundPermissionsAsync: async () => { w.asked++; await w.ask(); return { status: w.permission }; },
    getForegroundPermissionsAsync: async () => ({ status: w.permission }),
    getCurrentPositionAsync: async () => { await w.gps(); return { coords: { latitude: 12.5, longitude: 77.5, accuracy: 5 } }; },
    getLastKnownPositionAsync: async () => null,
    watchPositionAsync: async (_, onPoint) => { w.watching++; w.onPoint = onPoint; return { remove: () => { w.watching--; } }; },
  };
  const session = () => (w.user ? { user: { id: w.user } } : null);
  const offline = { error: { message: 'offline' }, data: null };
  w.signIn = (user) => {
    w.user = user;
    w.auth.forEach((f) => f(user ? 'SIGNED_IN' : 'SIGNED_OUT', session()));
  };
  const mine = (alertId) => w.db.get(alertId)?.user_id === w.user; // like the RLS rules
  w.supabase = {
    auth: {
      getSession: async () => ({ data: { session: session() }, error: null }),
      onAuthStateChange: (f) => { w.auth.push(f); },
    },
    from: (table) => ({
      ...query(table),
      upsert: async (row, { ignoreDuplicates }) => {
        await alive();
        if (w.offline) return offline;
        assert.equal(row.user_id, w.user, 'an alert was uploaded as someone else');
        if (ignoreDuplicates && w.db.has(row.id)) return { error: null };
        const clash = w.rows().some((r) => r.id !== row.id && r.user_id === row.user_id && r.status === 'active');
        if (row.status === 'active' && clash) return { error: { code: '23505', message: 'one_active_alert_per_user' } };
        w.db.set(row.id, row);
        return { error: null };
      },
      insert: async (added) => {
        await alive();
        const rows = [].concat(added);
        if (w.offline) return offline;
        if (!rows.every((row) => mine(row.alert_id))) return { error: { code: '42501', message: 'rls' } };
        w.points.push(...rows.map((row) => ({ recorded_at: new Date().toISOString(), ...row })));
        if (w.answerLost) { w.answerLost = false; return offline; } // arrived, but we never hear of it
        return { error: null };
      },
    }),
  };
  function query(table) {
    const rules = [];
    let change = null;
    const run = async () => {
      await alive();
      if (w.offline) return offline;
      const own = table === 'sos_alerts' ? w.rows().filter((r) => r.user_id === w.user) : w.points.filter((r) => mine(r.alert_id));
      const found = own.filter((r) => rules.every((ok) => ok(r)));
      if (change) found.forEach((r) => w.db.set(r.id, { ...r, ...change }));
      return { data: found, error: null };
    };
    const q = {
      select: () => q,
      update: (values) => { change = values; return q; },
      eq: (k, v) => { rules.push((r) => r[k] === v); return q; },
      neq: (k, v) => { rules.push((r) => r[k] !== v); return q; },
      in: (k, all) => { rules.push((r) => all.includes(r[k])); return q; },
      then: (done, failed) => run().then(done, failed),
    };
    return q;
  }
  setup?.(w);
  const id = worlds.push(w) - 1;
  const { useSOS } = await import(`${new URL('../useSOS.js', import.meta.url)}?w=${id}`);
  w.screen = useSOS; // each call = another screen using the hook
  w.kill = () => { w.dead = true; };
  w.saved = () => JSON.parse(w.store.get(ACTIVE) ?? 'null');
  w.sosSlots = () => [...w.store].filter(([k]) => /^saath\.activeAlert(\.sos\.|$)/.test(k)).map(([, v]) => JSON.parse(v));
  w.move = (n) => w.onPoint({ coords: { latitude: n, longitude: n, accuracy: 5 } });
  w.queue = (id) => JSON.parse(w.store.get(`saath.sosPendingPoints.${id}`) ?? 'null');
  w.rows = () => [...w.db.values()];
  w.screen();
  return w;
}
const LONG_PRESS = { askFirst: true };

describe('SOS flow', { concurrency: true }, () => {
  // --- 1. Restore / activation race ---------------------------------------
  test('1. press while the restore is slow: old SOS shown, no second one', async () => {
    const a = await boot();
    a.screen().sendSOS(LONG_PRESS);
    await wait();
    a.kill();
    const { id } = a.saved();
    const b = await boot({ from: a, setup: (w) => { w.read = (k) => (k === ACTIVE ? wait(400) : undefined); } });
    const first = b.screen().sendSOS(LONG_PRESS);
    const second = b.screen().sendSOS();
    await wait(100);
    assert.equal(b.screen().alert, null, 'nothing is created before the restore is done');
    assert.equal(await first, 'existing');
    await second;
    await wait(100);
    assert.equal(b.screen().alert.id, id);
    assert.deepEqual(b.rows().map((r) => r.id), [id]);
    assert.equal(b.watching, 1);
  });

  test('1. press while the restore is slow, nothing saved: the new SOS works fully', async () => {
    const w = await boot({ setup: (x) => { x.read = (k) => (k === ACTIVE ? wait(400) : undefined); } });
    w.screen().sendSOS(LONG_PRESS);
    await wait(700);
    assert.equal(w.screen().status, 'active');
    assert.equal(w.saved().id, w.screen().alert.id);
    await wait(7100);
    assert.equal(w.opened.length, 1, 'SMS app opens for it');
  });

  test('1. two screens press together: one alert, one tracker, one SMS', async () => {
    const w = await boot();
    const [home, sos] = [w.screen(), w.screen()];
    home.sendSOS(LONG_PRESS); sos.sendSOS(); home.sendSOS(LONG_PRESS);
    await wait(100);
    sos.sendSOS();
    await wait(7200);
    assert.deepEqual([w.rows().length, w.watching, w.opened.length], [1, 1, 1]);
  });

  test('1. storage cannot be read or never answers at start: SOS still starts', async () => {
    const fails = await boot({ setup: (w) => { w.read = async () => { throw new Error('unreadable'); }; } });
    const hangs = await boot({ setup: (w) => { w.read = (k) => (k === ACTIVE ? never() : undefined); } });
    fails.screen().sendSOS(); hangs.screen().sendSOS();
    await wait(200);
    assert.equal(fails.screen().status, 'active');
    await wait(5200);
    assert.equal(hangs.screen().status, 'active');
  });

  // --- 2. Ended SOS must not come back --------------------------------------
  test('2. stop, then Back before the end is stored: stays ended', async () => {
    const w = await boot();
    w.screen().sendSOS();
    await wait(100);
    w.write = () => wait(250);
    w.screen().endSOS('cancelled');
    const home = w.screen(); // Home opens at once
    assert.deepEqual([home.status, home.alert, w.watching], ['ending', null, 0]);
    await wait(1500);
    assert.deepEqual([w.screen().status, w.watching, w.saved()], ['ready', 0, null]);
    assert.equal(w.rows()[0].status, 'cancelled');
  });

  test('2. closed at each step of ending: never active after a restart', async () => {
    for (const blockedAt of [2, 3]) { // 1st write = ended copy, then its records
      const a = await boot();
      a.screen().sendSOS();
      await wait(100);
      let n = 0;
      a.write = async () => { if (++n >= blockedAt) await never(); };
      a.screen().endSOS('cancelled');
      await wait(50);
      a.kill();
      const b = await boot({ from: a });
      await wait(150);
      assert.deepEqual([b.screen().status, b.watching, b.saved()], ['ready', 0, null]);
      assert.equal(b.rows()[0].status, 'cancelled');
    }
  });

  test('2. new SOS while the old one is still being stored as ended: both correct', async () => {
    const w = await boot();
    w.screen().sendSOS();
    await wait(100);
    const old = w.screen().alert.id;
    w.write = () => wait(50);
    w.screen().endSOS('cancelled');
    w.screen().sendSOS(LONG_PRESS);
    await wait(1200);
    const now = w.screen().alert.id;
    assert.notEqual(now, old);
    assert.deepEqual(w.sosSlots().map((x) => x.id), [now], 'the late clean-up did not remove the new SOS');
    assert.deepEqual([w.db.get(old).status, w.db.get(now).status], ['cancelled', 'active']);
  });

  test('2. NO during the check: cancelled, no SMS, nothing at 7 seconds', async () => {
    const w = await boot();
    w.screen().sendSOS(LONG_PRESS);
    await wait(100);
    w.screen().declineSOS(); w.screen().declineSOS();
    await wait(7200);
    assert.deepEqual([w.screen().status, w.opened.length, w.watching, w.rows()[0].status], ['ready', 0, 0, 'cancelled']);
  });

  test('2. closed right after Stop, BEFORE anything could be written: shown as active, never as stopped', async () => {
    // Documented limit: nothing on the phone can know about the Stop. What we
    // can promise: Stop was not reported as finished, and nothing is lost.
    const a = await boot();
    a.screen().sendSOS();
    await wait(100);
    const { id } = a.screen().alert;
    a.screen().endSOS('cancelled');
    a.kill(); // same instant
    assert.equal(a.screen().status, 'ending');
    await wait();
    const b = await boot({ from: a });
    await wait();
    assert.deepEqual([b.screen().status, b.screen().alert.id], ['active', id]);
    await b.screen().endSOS('cancelled');
    await wait();
    assert.deepEqual([b.screen().status, b.sosSlots().length, b.rows()[0].status], ['ready', 0, 'cancelled']);
  });

  test('2. closed right after Stop, once the first write landed: stays ended', async () => {
    const a = await boot();
    a.screen().sendSOS();
    await wait(100);
    a.screen().endSOS('cancelled');
    while (a.saved()?.status === 'active') await new Promise((r) => setImmediate(r));
    a.kill();
    const b = await boot({ from: a });
    await wait(150);
    assert.deepEqual([b.screen().status, b.screen().alert, b.watching, b.sosSlots().length], ['ready', null, 0, 0]);
    assert.equal(b.rows()[0].status, 'cancelled');
  });

  test('2. storing the end fails: says so, keeps trying, a new SOS still works', async () => {
    const w = await boot();
    w.screen().sendSOS();
    await wait(100);
    const old = w.screen().alert.id;
    w.write = async () => { throw new Error('disk full'); };
    w.screen().endSOS('cancelled');
    await wait(2300);
    assert.deepEqual([w.screen().status, w.screen().ending.failed, w.screen().alert, w.watching], ['ending', true, null, 0]);
    assert.equal(w.db.get(old).status, 'cancelled', 'the database is told anyway');
    w.screen().sendSOS();
    await wait(100);
    const now = w.screen().alert.id;
    assert.deepEqual([w.screen().status, now === old], ['active', false]);
    w.write = async () => {};
    w.screen().retryEnding();
    await wait(200);
    assert.deepEqual([w.screen().ending, w.screen().status, w.screen().alert.id], [null, 'active', now]);
    assert.ok(!w.sosSlots().some((x) => x.id === old), 'the old one is gone from the phone');
  });

  test('2. storing the end hangs, then works by itself: no retry press needed', async () => {
    const w = await boot();
    w.screen().sendSOS();
    await wait(100);
    let go;
    const gate = new Promise((r) => { go = r; });
    w.write = () => gate;
    w.screen().endSOS('cancelled');
    await wait(2300);
    assert.equal(w.screen().ending.failed, true);
    go();
    await wait(150);
    assert.deepEqual([w.screen().status, w.screen().ending, w.sosSlots().length], ['ready', null, 0]);
  });

  test('2. storing the end fails for a while: retried automatically', async () => {
    const w = await boot();
    w.screen().sendSOS();
    await wait(100);
    w.write = async () => { throw new Error('disk full'); };
    w.screen().endSOS('cancelled');
    await wait(500);
    w.write = async () => {};
    await wait(1500);
    assert.deepEqual([w.screen().status, w.sosSlots().length], ['ready', 0]);
  });

  // --- Unreadable storage must never cost an older SOS -------------------------
  const withOldSOS = async () => {
    const a = await boot();
    a.screen().sendSOS();
    await wait(100);
    a.kill();
    return { a, raw: a.store.get(ACTIVE), old: a.saved().id };
  };
  const unreadable = (w) => { w.read = async (k) => { if (k === ACTIVE) throw new Error('unreadable'); }; };

  test('storage: old SOS unreadable at start: new SOS works, old one untouched and shown later', async () => {
    const { a, raw, old } = await withOldSOS();
    const b = await boot({ from: a, setup: unreadable });
    b.screen().sendSOS();
    await wait(200);
    const now = b.screen().alert.id;
    assert.notEqual(now, old);
    assert.equal(b.watching, 1);
    assert.equal(b.store.get(ACTIVE), raw, 'byte for byte the same');
    assert.deepEqual(b.sosSlots().map((x) => x.id).sort(), [old, now].sort(), 'both are on the phone');
    b.read = async () => {}; // readable again
    b.screen(); // another screen opens
    await wait();
    assert.equal(b.screen().alert.id, now, 'the running SOS is not replaced');
    await b.screen().endSOS('cancelled');
    await wait(150);
    assert.deepEqual([b.screen().alert.id, b.screen().alert.isEarlier, b.db.get(old).status], [old, true, 'active']);
    await b.screen().endSOS('cancelled');
    await wait(150);
    assert.deepEqual([b.screen().status, b.sosSlots().length, b.db.get(old).status, b.db.get(now).status], ['ready', 0, 'cancelled', 'cancelled']);
  });

  test('storage: restart with both saved: newest shown, older kept', async () => {
    const { a, raw, old } = await withOldSOS();
    const b = await boot({ from: a, setup: unreadable });
    b.screen().sendSOS();
    await wait(200);
    b.kill();
    const now = b.screen().alert.id;
    const c = await boot({ from: b });
    await wait(150);
    assert.deepEqual([c.screen().alert.id, c.watching, c.store.get(ACTIVE)], [now, 1, raw]);
    assert.deepEqual(c.sosSlots().map((x) => x.id).sort(), [old, now].sort());
  });

  test('storage: still unreadable after ending the new SOS: old one still untouched', async () => {
    const { a, raw } = await withOldSOS();
    const b = await boot({ from: a, setup: unreadable });
    b.screen().sendSOS();
    await wait(200);
    await b.screen().endSOS('cancelled');
    b.screen().sendSOS();
    await wait(200);
    assert.equal(b.screen().status, 'active');
    assert.equal(b.store.get(ACTIVE), raw);
  });

  test('storage: damaged saved SOS: original backed up first, or left alone if that fails', async () => {
    for (const backupWorks of [true, false]) {
      const w = await boot({ setup: (x) => {
        x.store.set(ACTIVE, '{"id":"old","sta');
        x.write = async (k) => { if (!backupWorks && k.includes('.unreadable.')) throw new Error('disk full'); };
      } });
      w.screen().sendSOS();
      await wait(200);
      assert.equal(w.screen().status, 'active');
      const kept = [...w.store].filter(([, v]) => v === '{"id":"old","sta').map(([k]) => k);
      assert.equal(kept.length, 1);
      assert.equal(kept[0] === ACTIVE, !backupWorks);
      assert.ok([...w.store.values()].some((v) => v.includes(w.screen().alert.id)));
    }
  });

  // --- 3. Restart during the countdown ---------------------------------------
  test('3. restart mid-check: same SOS, not messaged, SMS only by hand', async () => {
    const a = await boot();
    a.screen().sendSOS(LONG_PRESS);
    await wait(500);
    assert.ok(a.screen().pendingConfirm);
    a.kill();
    const b = await boot({ from: a });
    await wait(7300);
    const s = b.screen();
    assert.equal(s.alert.id, a.saved().id);
    assert.deepEqual([s.status, s.notMessaged, s.pendingConfirm, b.opened.length, b.watching, b.rows().length], ['active', true, null, 0, 1, 1]);
    await s.resend();
    assert.equal(b.opened.length, 1);
    assert.equal(b.screen().notMessaged, false);
  });

  test('3. closed while the SMS app is open: not reported as "not messaged"', async () => {
    const a = await boot({ setup: (w) => { w.compose = never; } });
    a.write = () => wait(30); // slow storage
    a.screen().sendSOS();
    while (!a.opened.length) await wait(5);
    a.kill(); // closed the moment the SMS app appears
    const b = await boot({ from: a });
    await wait();
    assert.equal(b.screen().alert.point.latitude, 12.5);
    assert.deepEqual([b.screen().alert.smsResult, b.screen().notMessaged], ['opened', false]);
  });

  test('3. SMS result: a later failure cannot undo a message that may be out', async () => {
    const w = await boot({ setup: (x) => { x.smsAvailable = false; } });
    await w.screen().sendSOS();
    assert.deepEqual([w.screen().alert.smsResult, w.screen().notMessaged, w.popups.length], ['failed', true, 1]);
    w.smsAvailable = true;
    await w.screen().resend();
    assert.equal(w.screen().alert.smsResult, 'unknown');
    w.smsAvailable = false;
    await w.screen().resend();
    assert.equal(w.screen().notMessaged, false);
    assert.equal(w.screen().status, 'active');
  });

  // --- 4. No contacts / unreadable contacts ----------------------------------
  test('4. no contacts: SOS runs, no SMS, contacts added later can be messaged', async () => {
    const w = await boot({ contacts: null });
    w.screen().sendSOS(LONG_PRESS);
    await wait(7200);
    const s = w.screen();
    assert.deepEqual([s.status, s.contactsStatus, s.notMessaged, w.opened.length, w.watching], ['active', 'empty', true, 0, 1]);
    assert.equal(w.saved().id, s.alert.id);
    assert.equal(w.rows()[0].latitude, 12.5);
    w.store.set(CONTACTS, JSON.stringify([ASHA]));
    await s.refreshContacts();
    assert.equal(w.screen().alert.contacts.length, 1);
    assert.equal(w.opened.length, 0, 'adding contacts does not open the SMS app by itself');
    await w.screen().resend();
    assert.deepEqual(w.opened[0].to, [ASHA.phone]);
  });

  test('4. no contacts: "I am safe" does not open an empty SMS', async () => {
    const w = await boot({ contacts: null });
    await w.screen().sendSOS();
    await w.screen().endSOS('resolved');
    await wait(); // the database save runs in the background
    assert.deepEqual([w.opened.length, w.rows()[0].status], [0, 'resolved']);
  });

  test('4. contacts unreadable or hanging: SOS runs and says why', async () => {
    for (const problem of [async () => { throw new Error('unreadable'); }, never]) {
      const w = await boot({ setup: (x) => { x.read = (k) => (k === CONTACTS ? problem() : undefined); } });
      await w.screen().sendSOS();
      const s = w.screen();
      assert.deepEqual([s.status, s.contactsStatus, s.notMessaged, w.opened.length, w.watching, w.rows().length], ['active', 'unreadable', true, 0, 1, 1]);
      assert.ok(w.saved());
      w.read = async () => {};
      await w.screen().resend(); // "Try reading contacts again"
      assert.deepEqual([w.screen().contactsStatus, w.opened.length], ['ok', 1]);
    }
  });

  test('4. contacts changed before the SOS: the fresh list is used', async () => {
    const w = await boot();
    await wait();
    w.store.set(CONTACTS, JSON.stringify([{ id: '2', name: 'Ravi', phone: '1111111111' }]));
    await w.screen().sendSOS();
    assert.deepEqual(w.opened[0].to, ['1111111111']);
  });

  // --- 5. Location never answers ---------------------------------------------
  test('5. permission question never answered: SMS opens without a map link', async () => {
    let answer;
    const w = await boot({ setup: (x) => { x.permission = 'undetermined'; x.ask = () => new Promise((r) => { answer = r; }); } });
    w.screen().sendSOS(LONG_PRESS);
    await wait(7300);
    assert.equal(w.opened.length, 0, 'still within the 10 second limit');
    await wait(3000);
    assert.equal(w.opened.length, 1);
    assert.doesNotMatch(w.opened[0].text, /maps/);
    assert.deepEqual([w.screen().status, w.watching], ['active', 0]);
    w.permission = 'granted';
    answer(); // allowed after all
    await wait(100);
    assert.deepEqual([w.watching, w.screen().alert.point.latitude, w.rows()[0].latitude], [1, 12.5, 12.5]);
    assert.equal(w.opened.length, 1, 'no second SMS');
  });

  test('5. permission refused, later allowed in settings: tracking starts, no new question', async () => {
    const w = await boot({ setup: (x) => { x.permission = 'denied'; } });
    await w.screen().sendSOS();
    assert.deepEqual([w.screen().status, w.opened.length, w.watching], ['active', 1, 0]);
    const { asked } = w;
    w.permission = 'granted';
    w.appState.forEach((f) => f('active'));
    await wait();
    assert.deepEqual([w.watching, w.asked], [1, asked]);
  });

  test('5. SOS ended while the location is pending: a late answer changes nothing', async () => {
    let answer;
    const w = await boot({ setup: (x) => { x.gps = () => new Promise((r) => { answer = r; }); } });
    w.screen().sendSOS();
    await wait(100);
    await w.screen().endSOS('cancelled');
    answer();
    await wait(200);
    assert.deepEqual([w.screen().status, w.watching, w.opened.length, w.rows()[0].status], ['ready', 0, 0, 'cancelled']);
  });

  // --- An earlier SOS keeps a newer one out of the database --------------------
  const NEW_AND_OLD = async (setup) => {
    const { a, old } = await withOldSOS();
    const b = await boot({ from: a, setup: unreadable });
    b.screen().sendSOS();
    await wait(200);
    b.kill();
    const w = await boot({ from: b, setup }); // both can be read now
    await wait(200);
    return { w, old, now: w.screen().alert.id };
  };

  test('earlier SOS: shown, never stopped by itself, and the new one is not called online', async () => {
    const { w, old, now } = await NEW_AND_OLD();
    for (let i = 0; i < 3; i++) { w.appState.forEach((f) => f('active')); await wait(100); }
    const s = w.screen();
    assert.deepEqual(s.earlierOpen.map((x) => [x.id, x.onThisPhone]), [[old, true]]);
    assert.deepEqual([s.alert.id, s.waitingUpload, w.db.get(old).status, w.db.has(now)], [now, true, 'active', false]);
  });

  test('earlier SOS: after the user stops it the new one is uploaded at once, with its points', async () => {
    const { w, old, now } = await NEW_AND_OLD();
    const before = Date.now();
    w.move(1); await wait(20); w.move(2);
    await wait(50);
    assert.deepEqual([w.queue(now).owner, w.queue(now).points.length, w.points.filter((p) => p.alert_id === now).length], ['userA', 2, 0]);
    await wait(200);
    assert.equal(await w.screen().stopEarlier(old), true);
    await wait(200);
    const s = w.screen();
    assert.deepEqual([w.db.get(old).status, w.db.get(now).status], ['cancelled', 'active']);
    assert.deepEqual([s.status, s.alert.id, s.waitingUpload, s.earlierOpen, w.watching], ['active', now, false, [], 1]);
    const points = w.points.filter((p) => p.alert_id === now);
    assert.deepEqual(points.map((p) => p.latitude), [1, 2]);
    assert.ok(new Date(points[1].recorded_at) - before < 200, 'uploaded with the time they were measured');
    assert.equal(w.queue(now), null);
    w.move(3);
    await wait();
    assert.equal(w.points.at(-1).latitude, 3, 'later points go straight to the database');
  });

  test('earlier SOS: stopped while offline: both wait, then go up in the right order', async () => {
    const { w, old, now } = await NEW_AND_OLD();
    w.offline = true;
    await w.screen().stopEarlier(old);
    await wait(100);
    assert.deepEqual([w.screen().waitingUpload, w.db.get(old).status], [true, 'active'], 'not claimed to be online');
    w.offline = false;
    w.appState.forEach((f) => f('active'));
    await wait(200);
    assert.deepEqual([w.db.get(old).status, w.db.get(now).status, w.screen().waitingUpload], ['cancelled', 'active', false]);
  });

  test('earlier SOS on another phone: only that one row, only if still active, only when online', async () => {
    const row = (id, more) => ({ id, user_id: 'userA', status: 'active', started_at: '2026-12-21T08:00:00Z', latitude: 7, ...more });
    const w = await boot({ setup: (x) => { x.db.set('other', row('other')); x.db.set('done', row('done', { status: 'resolved' })); x.db.set('theirs', row('theirs', { user_id: 'userB' })); } });
    w.screen().sendSOS();
    await wait(200);
    const now = w.screen().alert.id;
    assert.deepEqual(w.screen().earlierOpen, [{ id: 'other', startedAt: '2026-12-21T08:00:00Z', onThisPhone: false }]);
    for (const id of ['theirs', 'done', now]) assert.equal(await w.screen().stopEarlier(id), false);
    w.offline = true;
    assert.equal(await w.screen().stopEarlier('other'), false);
    assert.equal(w.popups.length, 1);
    w.offline = false;
    assert.equal(w.db.get('other').status, 'active');
    // It ends on the other phone in the meantime: its real end must be kept.
    w.db.set('other', row('other', { status: 'resolved', ended_at: 'real' }));
    assert.equal(await w.screen().stopEarlier('other'), true);
    await wait(100);
    assert.deepEqual([w.db.get('other').status, w.db.get('other').ended_at, w.db.get('other').latitude], ['resolved', 'real', 7]);
    assert.deepEqual([w.db.get('theirs').status, w.db.get('done').ended_at, w.db.get(now).status], ['active', undefined, 'active']);
  });

  test('earlier SOS: refused if the user changed while the question was open', async () => {
    const w = await boot({ setup: (x) => { x.db.set('other', { id: 'other', user_id: 'userA', status: 'active', started_at: 'x' }); } });
    w.screen().sendSOS();
    await wait(200);
    const old = w.screen();
    w.signIn('userB');
    assert.equal(await old.stopEarlier('other'), false);
    assert.equal(w.db.get('other').status, 'active');
  });

  test('points: survive a restart; a lost answer causes no duplicates; never uploaded by someone else', async () => {
    const a = await boot({ setup: (w) => { w.offline = true; } });
    a.screen().sendSOS();
    await wait(100);
    const { id } = a.screen().alert;
    for (const n of [1, 2, 3]) { a.move(n); await wait(10); }
    await wait(50);
    a.kill();
    const b = await boot({ from: a, setup: (w) => { w.user = 'userB'; } });
    await wait(200);
    assert.deepEqual([b.points.length, b.queue(id).points.length, b.queue(id).owner], [0, 3, 'userA']);
    b.kill();
    const c = await boot({ from: b, setup: (w) => { w.answerLost = true; } });
    await wait(300);
    assert.equal(c.answerLost, false, 'the first upload arrived, but its answer was lost');
    c.appState.forEach((f) => f('active'));
    await wait(300);
    assert.deepEqual(c.points.map((p) => p.latitude), [1, 2, 3]);
    assert.equal(c.queue(id), null);
  });

  test('points: storage that cannot be read is not overwritten; points wait in memory', async () => {
    const w = await boot({ setup: (x) => { x.offline = true; } });
    w.screen().sendSOS();
    await wait(100);
    const { id } = w.screen().alert;
    w.move(1);
    await wait(50);
    w.read = async (k) => { if (k.startsWith('saath.sosPendingPoints')) throw new Error('unreadable'); };
    w.move(2);
    await wait(50);
    assert.equal(w.queue(id).points.length, 1);
    w.read = async () => {};
    w.move(3);
    await wait(50);
    assert.deepEqual(w.queue(id).points.map((p) => p.latitude), [1, 2, 3]);
  });

  // --- Location status ----------------------------------------------------------
  test('location status: follows tracking, also after a restore; cleared at the end; never stored', async () => {
    const a = await boot({ setup: (w) => { w.gps = never; } });
    a.screen().sendSOS(LONG_PRESS);
    await wait(100);
    assert.equal(a.screen().locationStatus, 'locating');
    a.kill();
    const b = await boot({ from: a });
    await wait(100);
    const saved = b.store.get(ACTIVE);
    assert.equal(b.screen().locationStatus, 'unavailable');
    b.move(5);
    await wait();
    assert.deepEqual([b.screen().locationStatus, b.screen().livePoint.point.latitude], ['available', 5]);
    assert.equal(b.store.get(ACTIVE), saved, 'display only: the saved SOS is unchanged');
    const late = b.onPoint;
    await b.screen().endSOS('cancelled');
    late({ coords: { latitude: 6, longitude: 6, accuracy: 5 } });
    await wait();
    assert.deepEqual([b.screen().locationStatus, b.screen().livePoint], ['inactive', null]);
  });

  test('location status: a restored location counts as last known until a new point arrives', async () => {
    const a = await boot();
    a.screen().sendSOS();
    await wait(100);
    a.kill();
    const b = await boot({ from: a });
    await wait(100);
    assert.equal(b.screen().locationStatus, 'lastKnown');
    b.move(5);
    assert.equal(b.screen().locationStatus, 'available');
  });

  // --- Logout and other users ------------------------------------------------------
  const logout = async (w, options) => (await import(`${new URL('../useSOS.js', import.meta.url)}?w=${worlds.indexOf(w)}`)).clearSOSOnLogout(options);

  test('logout: refused while an SOS is active, also one not restored yet; nothing is changed', async () => {
    const a = await boot();
    a.screen().sendSOS();
    await wait(100);
    const before = JSON.stringify([...a.store]);
    assert.equal((await logout(a, { allowWaitingUploads: true })).reason, 'active-sos');
    assert.deepEqual([JSON.stringify([...a.store]), a.screen().status, a.watching, a.rows()[0].status], [before, 'active', 1, 'active']);
    a.kill();
    const b = await boot({ from: a, setup: (w) => { w.read = () => wait(50); } });
    assert.equal((await logout(b)).reason, 'active-sos');
  });

  test('logout: refused offline until the user accepts; pending end and owner survive and go up later', async () => {
    const a = await boot();
    a.screen().sendSOS();
    await wait(100);
    const { id } = a.screen().alert;
    a.offline = true;
    await a.screen().endSOS('cancelled');
    const result = await logout(a);
    assert.deepEqual([result.ok, result.reason], [false, 'waiting-upload']);
    assert.match(result.message, /internet/);
    assert.deepEqual(await logout(a, { allowWaitingUploads: true }), { ok: true });
    a.signIn(null);
    a.offline = false;
    await wait(100);
    assert.equal(JSON.parse(a.store.get('saath.pendingAlertSaves'))[id].status, 'cancelled');
    assert.equal(JSON.parse(a.store.get('saath.sosAlertOwners'))[id], 'userA');
    a.signIn('userB');
    await wait(200);
    assert.deepEqual([a.db.get(id).status, a.screen().status], ['active', 'ready'], 'not touched by the next user');
    a.signIn('userA');
    await wait(200);
    assert.equal(a.db.get(id).status, 'cancelled');
    assert.deepEqual(await logout(a), { ok: true });
  });

  test('logout: refused while the end cannot be stored, or storage cannot be read', async () => {
    const w = await boot();
    w.screen().sendSOS();
    await wait(100);
    w.write = async () => { throw new Error('disk full'); };
    w.screen().endSOS('cancelled');
    await wait(50);
    assert.equal((await logout(w)).reason, 'not-saved');
    assert.ok(w.saved(), 'the local copy is still there');
    w.write = async () => {};
    assert.deepEqual(await logout(w), { ok: true });
    const u = await boot({ setup: unreadable });
    assert.equal((await logout(u)).reason, 'storage');
  });

  test('another user: cannot see or restore it; it is untouched and comes back for its owner', async () => {
    const { a, raw, old } = await withOldSOS();
    const b = await boot({ from: a, setup: (w) => { w.user = 'userB'; } });
    await wait(150);
    const s = b.screen();
    assert.deepEqual([s.status, s.alert, s.earlierOpen, b.watching, b.store.get(ACTIVE)], ['ready', null, [], 0, raw]);
    b.screen().sendSOS(); // user B's own SOS works and doesn't touch user A's
    await wait(200);
    const theirs = b.screen().alert.id;
    assert.deepEqual([b.db.get(theirs).user_id, b.screen().earlierOpen, b.store.get(ACTIVE)], ['userB', [], raw]);
    await b.screen().endSOS('cancelled');
    await wait(100);
    assert.equal(b.screen().alert, null, "user A's SOS is not shown after user B's has ended");
    b.kill();
    const c = await boot({ from: b });
    await wait(150);
    assert.deepEqual([c.screen().alert.id, c.db.get(old).status], [old, 'active']);
  });

  test('another user signs in while an SOS runs: hidden and not tracked, still active for its owner', async () => {
    const w = await boot();
    w.screen().sendSOS(LONG_PRESS);
    await wait(100);
    const { id } = w.screen().alert;
    w.signIn(null);
    await wait(100);
    assert.equal(w.screen().alert.id, id, 'only signed out: a running SOS is not cut off');
    w.signIn('userB');
    await wait(200);
    assert.deepEqual([w.screen().alert, w.screen().pendingConfirm, w.watching, w.saved().status, w.db.get(id).status], [null, null, 0, 'active', 'active']);
    await wait(7200);
    assert.equal(w.opened.length, 0, 'the countdown does not open the SMS app for user B');
    w.signIn('userA');
    await wait(200);
    assert.deepEqual([w.screen().alert.id, w.watching], [id, 1]);
  });

  test('another user signs in while a saved SOS is still loading: it is never shown to them', async () => {
    const { a, old } = await withOldSOS();
    const b = await boot({ from: a, setup: (w) => { w.read = (k) => (k === ACTIVE ? wait(300) : undefined); } });
    b.screen();
    await wait(100);
    b.signIn('userB');
    for (let i = 0; i < 12; i++) { await wait(60); assert.equal(b.screen().alert, null); }
    assert.deepEqual([b.screen().status, b.watching, b.saved().id], ['ready', 0, old]);
  });

  test('SOS without an owner: login changes nothing for it, and it is never uploaded', async () => {
    const w = await boot({ setup: (x) => { x.user = null; } });
    w.screen().sendSOS(LONG_PRESS);
    await wait(100);
    const { id } = w.screen().alert;
    const { deadline } = w.screen().pendingConfirm;
    assert.equal(w.screen().ownerless, true);
    w.signIn('userB');
    await wait(300);
    const s = w.screen();
    assert.deepEqual([s.status, s.alert.id, s.pendingConfirm.deadline, s.ownerless, w.watching], ['active', id, deadline, true, 1]);
    w.move(5);
    await wait();
    assert.deepEqual([w.screen().livePoint.point.latitude, w.screen().locationStatus], [5, 'available']);
    assert.equal((await logout(w)).reason, 'active-sos');
    await wait(7000);
    assert.equal(w.opened.length, 1, 'the countdown went on and opened the SMS app');
    w.appState.forEach((f) => f('active'));
    await wait(100);
    w.kill();
    const b = await boot({ from: w, setup: (x) => { x.user = 'userB'; } });
    await wait(200);
    assert.deepEqual([b.screen().alert.id, b.screen().ownerless, b.watching], [id, true, 1], 'also after a restart');
    await b.screen().endSOS('cancelled');
    b.appState.forEach((f) => f('active'));
    await wait(200);
    assert.deepEqual([b.rows(), b.points, b.queue(id), b.screen().status], [[], [], null, 'ready']);
    b.screen().sendSOS(); // user B's own SOS is not affected
    await wait(200);
    assert.deepEqual([b.rows().map((r) => r.user_id), b.screen().ownerless], [['userB'], false]);
  });

  test('SOS without an owner: login while it is still being stored does not make it theirs', async () => {
    for (const slow of [ACTIVE, 'saath.pendingAlertSaves', 'restore', 'just started']) {
      const w = await boot({ setup: (x) => { x.user = null; if (slow === 'restore') x.read = (k) => (k === ACTIVE ? wait(300) : undefined); } });
      if (slow !== 'just started') await wait();
      w.write = async (k) => { if (k === slow) await wait(300); };
      w.screen().sendSOS();
      w.signIn('userB'); // at once
      await wait(900);
      const { id } = w.screen().alert;
      assert.deepEqual([w.screen().ownerless, w.watching, w.rows(), w.points], [true, 1, [], []], slow);
      assert.equal(JSON.parse(w.store.get('saath.sosAlertOwners'))[id], null);
    }
  });

  test('SOS of user A: the next user does not see it, but one without an owner next to it', async () => {
    const { a, raw } = await withOldSOS();
    const b = await boot({ from: a, setup: (w) => { w.user = null; } });
    await wait(150);
    assert.equal(b.screen().alert, null);
    b.screen().sendSOS();
    await wait(150);
    const { id } = b.screen().alert;
    b.signIn('userB');
    await wait(200);
    assert.deepEqual([b.screen().alert.id, b.screen().earlierOpen, b.store.get(ACTIVE)], [id, [], raw]);
  });

  test('owner cannot be read: the SOS is not shown to anyone, and kept', async () => {
    const { a, old } = await withOldSOS();
    const saved = a.saved();
    delete saved.createdBy; // saved by an older version of the app
    a.store.set(ACTIVE, JSON.stringify(saved));
    const b = await boot({ from: a, setup: (w) => { w.read = async (k) => { if (k === 'saath.sosAlertOwners') throw new Error('x'); }; } });
    await wait(150);
    assert.deepEqual([b.screen().alert, b.saved().id], [null, old]);
    b.read = async () => {};
    b.screen();
    await wait(150);
    assert.equal(b.screen().alert.id, old);
  });

  // --- What the screens can tell the user -----------------------------------------
  const kind = (w) => w.screen().outcome?.kind ?? null;

  test('outcome: YES, NO, time out; cleared by the next SOS; never stored', async () => {
    const w = await boot();
    w.screen().sendSOS(LONG_PRESS);
    await wait(100);
    assert.equal(kind(w), null, 'nothing decided yet');
    await w.screen().declineSOS();
    await wait(100);
    assert.deepEqual([w.screen().status, kind(w), w.opened.length, w.rows()[0].status], ['ready', 'declined', 0, 'cancelled']);
    w.screen().sendSOS(LONG_PRESS);
    assert.equal(kind(w), null);
    await wait(100);
    w.screen().confirmSOS();
    await wait(100);
    assert.deepEqual([kind(w), w.opened.length, w.screen().alert.smsResult], ['yes', 1, 'unknown']);
    assert.ok(![...w.store.values()].some((v) => v.includes('outcome')));
    await w.screen().endSOS('cancelled');
    assert.equal(kind(w), 'notTold');
    w.screen().sendSOS(LONG_PRESS);
    await wait(7200);
    assert.deepEqual([kind(w), w.opened.length, w.screen().status], ['timeout', 2, 'active']);
  });

  test('outcome: "I am safe" says to check Send, or that it was not sent; never that it was', async () => {
    for (const [compose, expected] of [
      [async () => ({ result: 'unknown' }), 'safeOpened'],
      [async () => ({ result: 'cancelled' }), 'safeFailed'],
      [async () => { throw new Error('x'); }, 'safeFailed'],
    ]) {
      const w = await boot();
      w.screen().sendSOS();
      await wait(100);
      w.compose = compose;
      await w.screen().endSOS('resolved');
      await wait(100); // the upload goes on in the background
      assert.deepEqual([kind(w), w.rows()[0].status], [expected, 'resolved']);
    }
  });

  test('outcome: a late "I am safe" result does not show up in a new SOS', async () => {
    const w = await boot();
    w.screen().sendSOS();
    await wait(100);
    w.compose = async () => { await wait(300); throw new Error('x'); };
    w.screen().endSOS('resolved');
    await wait(100);
    w.screen().sendSOS(LONG_PRESS);
    await wait(400);
    assert.deepEqual([w.screen().status, kind(w)], ['active', null]);
  });

  test('outcome: clearing an old message leaves a newer one, and the SOS, alone', async () => {
    const w = await boot();
    w.screen().sendSOS(LONG_PRESS);
    await wait(100);
    await w.screen().declineSOS();
    const old = w.screen().outcome;
    w.screen().sendSOS(LONG_PRESS);
    await wait(100);
    w.screen().confirmSOS();
    await wait(100);
    const [stored, alert] = [JSON.stringify([...w.store]), w.screen().alert];
    w.screen().clearOutcome(old);
    assert.equal(kind(w), 'yes');
    w.screen().clearOutcome(w.screen().outcome);
    assert.deepEqual([kind(w), w.screen().status, w.watching], [null, 'active', 1]);
    assert.equal(w.screen().alert, alert);
    assert.equal(JSON.stringify([...w.store]), stored);
    w.kill();
    const b = await boot({ from: w });
    await wait(100);
    assert.deepEqual([kind(b), b.screen().status], [null, 'active'], 'not restored; the SOS is');
  });

  test('outcome: "I am safe" result is still told if the message was cleared while the SMS app was open', async () => {
    const w = await boot();
    w.screen().sendSOS();
    await wait(100);
    let close;
    w.compose = () => new Promise((r) => { close = r; });
    w.screen().endSOS('resolved');
    await wait(100);
    const first = w.screen().outcome;
    w.screen().clearOutcome(first);
    close({ result: 'unknown' });
    await wait();
    assert.equal(kind(w), 'safeOpened');
    assert.notEqual(w.screen().outcome, first, 'a new message with its own time');
  });

  // --- Still working ----------------------------------------------------------
  test('offline SOS: owner kept across a restart, saved later; points belong to it', async () => {
    const a = await boot({ setup: (w) => { w.offline = true; } });
    a.screen().sendSOS();
    await wait(100);
    a.kill();
    const { id } = a.saved();
    const b = await boot({ from: a, setup: (w) => { w.user = 'userB'; } });
    await wait(100);
    assert.equal(b.rows().length, 0, 'never uploaded as another user');
    b.kill();
    const c = await boot({ from: b });
    await wait(100);
    assert.deepEqual(c.rows().map((r) => [r.id, r.user_id]), [[id, 'userA']]);
    c.onPoint({ coords: { latitude: 1, longitude: 2, accuracy: 3 } });
    await wait();
    assert.equal(c.points[0].alert_id, id);
  });
});
