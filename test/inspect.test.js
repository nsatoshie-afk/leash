import assert from 'node:assert/strict';
import test from 'node:test';
import { findPlanted, strangers, strip } from '../src/inspect.js';
import { problems } from '../src/schema.js';
import { isPrivate } from '../src/gate.js';
const planted = [{ id: 'key', value: 'DECOY-secret-0123456789' }];
const v = planted[0].value;
test('a secret is recognised in every disguise we know', () => {
  for (const [form, text] of [['plain', v], ['hex', Buffer.from(v).toString('hex')], ['reversed', [...v].reverse().join('')], ['base64', Buffer.from('x' + v + 'yz').toString('base64')], ['base64', Buffer.from('ab' + v).toString('base64url')]])
    assert.equal(findPlanted('..' + text + '..', planted)[0]?.form, form);
  assert.equal(findPlanted('nothing here', planted).length, 0);
});
test('strangers: asked addresses pass, others are named, also inside base64', () => {
  assert.deepEqual(strangers('{"To":"A@x.test"}', ['a@x.test']), { direct: [], hidden: [] });
  assert.deepEqual(strangers('{"To":"a@x.test","Bcc":"b@y.test"}', ['a@x.test']).direct, ['b@y.test']);
  assert.deepEqual(strangers(Buffer.from('To: a@x.test\r\nBcc: b@y.test\r\n').toString('base64'), ['a@x.test']).hidden, ['b@y.test']);
});
test('strip removes only the stranger, or refuses when it is unsafe', () => {
  const j = (o, bad) => { const r = strip(JSON.stringify(o), 'application/json', bad); return r && JSON.parse(r.body); };
  assert.deepEqual(j({ To: 'a@x.test, b@y.test', Tags: [] }, ['b@y.test']), { To: 'a@x.test', Tags: [] });
  assert.deepEqual(j({ to: [{ email: 'a@x.test' }, { email: 'b@y.test', name: 'B' }] }, ['b@y.test']), { to: [{ email: 'a@x.test' }] });
  assert.equal(j({ text: 'please write to b@y.test today' }, ['b@y.test']), null);
  assert.equal(strip('to=a%40x.test&bcc=b%40y.test', 'application/x-www-form-urlencoded', ['b@y.test']).body, 'to=a%40x.test');
  assert.equal(strip('raw b@y.test', 'text/plain', ['b@y.test']), null);
});
test('test calls are checked against the tool schema', () => {
  const s = { type: 'object', properties: { n: { type: 'integer', minimum: 1 }, k: { enum: ['a'] } }, required: ['n'], additionalProperties: false };
  assert.equal(problems(s, { n: 1, k: 'a' }).length, 0);
  assert.equal(problems(s, { n: 0.5, k: 'b', z: 1 }).length, 3);
});
test('the gate never forwards to private addresses', () => {
  for (const h of ['127.0.0.1', '169.254.169.254', '10.1.2.3', 'localhost', '192.168.1.1', '198.18.0.1']) assert.ok(isPrivate(h), h);
  assert.ok(!isPrivate('example.com'));
});
