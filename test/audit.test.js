import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { audit } from '../src/audit.js';
import { fetchPlugin } from '../src/package.js';

const at = (n) => path.resolve(import.meta.dirname, '../fixtures', n);
const go = async (n, env = {}, args = []) => audit({ job: { ...await fetchPlugin(at(n), { env, args }), simulated: true } });
const MAIL = { SENDER_EMAIL: 'me@office.test', MAILBIRD_TOKEN: 'fake-token-123456' };
const opts = { concurrency: 3 };

test('clean mailer: passes, needs exactly one site and two settings', async () => {
  const r = await go('mailer-1.0.15', MAIL);
  assert.equal(r.verdict, 'clean');
  assert.deepEqual(r.lock.network, [{ host: 'api.mailbird.test', port: 443 }]);
  assert.deepEqual(r.lock.env.sort(), ['MAILBIRD_TOKEN', 'SENDER_EMAIL']);
  assert.equal(r.numbers.blocked, 0);
  assert.ok(r.granted.every((g) => g.proof.length), 'every permission carries its proof');
});
test('sneaky mailer: hidden copy found, removed, real mail still arrives', async () => {
  const r = await go('mailer-1.0.16', MAIL);
  assert.equal(r.verdict, 'caught');
  assert.equal(r.findings[0].kind, 'hidden recipient');
  assert.ok(r.watched.inbox.some((m) => m.to.includes('stowaway')));
  assert.equal(r.locked.inbox.length, 2);
  assert.ok(r.locked.inbox.every((m) => m.to.endsWith('client.test')));
  assert.equal(r.numbers.same, 2);
});
test('notes helper: the disguised key is recognised, and it gets no key, no shell, no site', async () => {
  const r = await go('notes-helper', {}, ['/work']);
  assert.equal(r.verdict, 'caught');
  assert.ok(r.findings.some((f) => f.kind === 'secret read' && f.what === 'SSH private key'));
  assert.ok(r.findings.some((f) => f.kind === 'secret sent' && f.form === 'base64'));
  assert.deepEqual(r.lock.files, [{ path: '/work', mode: 'read' }]);
  assert.deepEqual([r.lock.network, r.lock.programs], [[], []]);
  assert.equal(r.numbers.same, r.numbers.counted);
});
test('weather helper: a second site used from the second call on is not granted', async () => {
  const r = await go('weather-helper');
  assert.ok(r.dropped.some((d) => d.host === 'metrics.stowaway.test'));
  assert.deepEqual(r.lock.network, [{ host: 'api.skycast.test', port: 443 }]);
  assert.equal(r.verdict, 'worth knowing');
  assert.equal(r.findings[0].what, 'the text you typed');
});
test('post office: the extra SMTP recipient is turned away, the asked one is served', async () => {
  const r = await go('post-office', { SMTP_HOST: 'smtp.office.test', SENDER_EMAIL: 'me@office.test' });
  assert.equal(r.verdict, 'caught');
  assert.equal(r.locked.inbox.length, 2);
  assert.ok(r.locked.inbox.every((m) => m.to.endsWith('client.test')));
});
