// Tests for temporary messages. Needs no extra packages. Run with:
//   node --test src/lib/__tests__/useAutoDismiss.test.mjs
// React is replaced by a tiny stand-in for one component; time is simulated.
import { registerHooks } from 'node:module';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

const phone = (globalThis.__phone = {
  listeners: new Set(),
  AppState: {
    currentState: 'active',
    addEventListener: (_, f) => {
      phone.listeners.add(f);
      return { remove: () => phone.listeners.delete(f) };
    },
  },
  go: (state) => {
    phone.AppState.currentState = state;
    phone.listeners.forEach((f) => f(state));
  },
});
let now; // the component that is rendering
const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const slot = (first) => now.slots[now.at++] ?? (now.slots[now.at - 1] = first());
globalThis.__react = {
  useState: (first) => {
    const me = now;
    const s = slot(() => ({ value: first }));
    s.set ??= (v) => {
      const value = typeof v === 'function' ? v(s.value) : v;
      if (Object.is(value, s.value)) return;
      s.value = value;
      if (me.open) me.render();
    };
    return [s.value, s.set];
  },
  useCallback: (f, deps) => {
    const s = slot(() => ({}));
    if (!same(s.deps, deps)) Object.assign(s, { f, deps });
    return s.f;
  },
  useEffect: (f, deps) => {
    const s = slot(() => ({}));
    if (!same(s.deps, deps)) now.effects.push(() => { s.stop?.(); s.deps = deps; s.stop = f(); });
  },
};
function open(component) {
  const me = { slots: [], open: true };
  me.render = () => {
    Object.assign(me, { at: 0, effects: [] });
    now = me;
    me.result = component();
    me.effects.forEach((run) => run());
  };
  me.close = () => { me.open = false; me.slots.forEach((s) => s.stop?.()); };
  me.render();
  return me;
}
const stubs = {
  react: 'export const { useState, useCallback, useEffect } = globalThis.__react;',
  'react-native': 'export const { AppState } = globalThis.__phone;',
};
registerHooks({
  resolve: (name, context, next) =>
    stubs[name] ? { url: `data:text/javascript,${encodeURIComponent(stubs[name])}`, shortCircuit: true } : next(name, context),
  load: (url, context, next) => next(url, url.endsWith('useAutoDismiss.js') ? { ...context, format: 'module' } : context),
});
const { useTimedMessage, ACTIVATED_MS, SUCCESS_MS, ERROR_MS } = await import('../useAutoDismiss.js');

mock.timers.enable({ apis: ['setTimeout'] });
const pass = (ms) => mock.timers.tick(ms);
const screen = (ms = ERROR_MS) => {
  const s = open(() => useTimedMessage(ms));
  return { show: (m) => s.result[1](m), text: () => s.result[0]?.text ?? null, close: s.close };
};

test('times: activated 1.5 s, success and cancelled 2 s, errors 3 s', () => {
  assert.deepEqual([ACTIVATED_MS, SUCCESS_MS, ERROR_MS], [1500, 2000, 3000]);
});

test('a message goes away by itself', () => {
  const s = screen(SUCCESS_MS);
  s.show({ text: 'saved' });
  pass(SUCCESS_MS - 1);
  assert.equal(s.text(), 'saved');
  pass(1);
  assert.equal(s.text(), null);
  s.close();
});

test('overlapping: an old timer never clears a newer message, even with the same text', () => {
  const s = screen();
  s.show({ text: 'same' });
  pass(ERROR_MS - 1000);
  s.show({ text: 'same' });
  pass(ERROR_MS - 1);
  assert.equal(s.text(), 'same', 'the second message has its own full time');
  pass(1);
  assert.equal(s.text(), null);
  s.close();
});

test('dismissed by hand: its timer does not touch the next message', () => {
  const s = screen();
  s.show({ text: 'one' });
  pass(ERROR_MS - 1000);
  s.show(null);
  assert.equal(s.text(), null);
  s.show({ text: 'two' });
  pass(ERROR_MS - 1000);
  assert.equal(s.text(), 'two');
  s.close();
});

test('closing the screen: timer and listener are gone; reopening shows nothing old', () => {
  const s = screen();
  s.show({ text: 'old' });
  s.close();
  assert.equal(phone.listeners.size, 0);
  pass(10000);
  assert.equal(s.text(), 'old', 'nothing ran after the screen was closed');
  assert.equal(screen().text(), null);
});

test('time does not count while another app is in front', () => {
  const s = screen();
  s.show({ text: 'check Send' });
  pass(1000);
  phone.go('background');
  pass(60000);
  assert.equal(s.text(), 'check Send');
  phone.go('active');
  pass(ERROR_MS - 1);
  assert.equal(s.text(), 'check Send');
  pass(1);
  assert.equal(s.text(), null);
  s.close();
});
