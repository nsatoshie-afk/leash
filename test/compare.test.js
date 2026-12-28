import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../src/verify.js';
const run = (text) => ({ calls: [{ tool: 't', args: {}, ok: true, text, changed: [], delivered: [] }] });
const row = (a, b, c) => compare(run(a), run(b), run(c)).rows[0];

test('a new time or a random id is still the same answer', () => {
  const r = row('saved 0a1b2c3d4e at 11:42, 58 bytes', 'saved 9f8e7d6c5b at 11:43, 58 bytes', 'saved 1234abcd99 at 12:01, 58 bytes');
  assert.equal(r.same, true); assert.equal(r.steady, false); assert.equal(r.varies, false);
});
test('a part that went missing under the lock is not the same answer', () => {
  const r = row('checked 11:42\nweather service: up', 'checked 11:43\nweather service: up', 'checked 11:44\nweather service: no response');
  assert.equal(r.same, false); assert.match(r.why, /different answer/);
});
test('when answers vary, a problem that only shows under the lock still counts', () => {
  assert.equal(row('sunny', 'light rain', 'air quality unavailable').same, false);
  const r = row('sunny', 'light rain', 'cloudy');
  assert.equal(r.same, true); assert.equal(r.varies, true);
});
test('the reason names the line that changed', () => {
  assert.equal(row('id 1\nsent: yes', 'id 1\nsent: yes', 'id 1\nsent: no').why, 'different answer: sent: no');
  assert.equal(row('id 1\nsent: yes', 'id 1\nsent: yes', 'id 1').why, 'missing from the answer: sent: yes');
});
