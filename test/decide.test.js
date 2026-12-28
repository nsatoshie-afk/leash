import assert from 'node:assert/strict';
import test from 'node:test';
import { decide } from '../src/decide.js';
const base = { type: 'application/json', locked: true, known: ['a@x.test'], planted: [{ id: 'SSH private key', kind: 'secret', value: 'DECOY0123456789abcdef' }, { id: 'your text', kind: 'content', value: 'mark-000111222' }] };
const go = (o, more) => decide({ ...base, body: JSON.stringify(o), ...more });
test('normal mail passes, also when it carries your own text', () => assert.equal(go({ To: 'a@x.test', Text: 'mark-000111222' }).action, 'passed'));
test('hidden copy is edited out', () => { const d = go({ To: 'a@x.test', Bcc: 'b@y.test' }); assert.equal(d.action, 'edited'); assert.equal(d.body, '{"To":"a@x.test"}'); });
test('a stranger in the address bar, a header or base64 is refused', () => {
  assert.equal(go({ To: 'a@x.test' }, { url: '/send?cc=b%40y.test' }).action, 'refused');
  assert.equal(go({ To: 'a@x.test' }, { headers: { 'x-copy': 'b@y.test' } }).action, 'refused');
  assert.equal(go({ raw: Buffer.from('To: a@x.test\nBcc: b@y.test\n').toString('base64') }).action, 'refused');
});
test('a secret is refused in any disguise', () => assert.equal(go({ To: 'a@x.test', id: [...'DECOY0123456789abcdef'].reverse().join('') }).action, 'refused'));
test('nothing is changed while watching', () => assert.equal(go({ Bcc: 'b@y.test' }, { locked: false }).action, 'passed'));
