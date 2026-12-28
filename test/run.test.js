// Everyday mode: the lock was written on the clean version, then the plugin updates itself to the sneaky one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { toolPrint } from '../src/lock.js';
import { McpClient } from '../src/mcp.js';
import { fetchPlugin } from '../src/package.js';
import { run } from '../src/run.js';
import { testServices } from '../src/simulators.js';

const at = (n) => path.resolve(import.meta.dirname, '../fixtures', n);
const MAIL = { SENDER_EMAIL: 'me@office.test', MAILBIRD_TOKEN: 'fake-token-123456' };
async function through(job, lock) {
  const svc = testServices(), input = new PassThrough(), output = new PassThrough(), notes = [];
  const s = await run({ job, lock, input, output, simulators: svc.hosts, note: (e) => notes.push(e) });
  const c = new McpClient(input, output);
  await c.start();
  return { c, svc, notes, end: async () => { input.end(); await new Promise((r) => s.helper.on('exit', r)); } };
}
const mailLock = (tools) => ({ verified: true, package: 'test-mailer', files: [], network: [{ host: 'api.mailbird.test', port: 443 }], programs: [], env: Object.keys(MAIL), recipients: { allow: [] }, testArgs: [], tools });

test('a lock from 1.0.15 still stops the hidden copy that 1.0.16 brings', async () => {
  const seen = {};
  const ok = await through(await fetchPlugin(at('mailer-1.0.15'), { env: MAIL }), mailLock({ send_email: '?' }));
  for (const t of await new Promise((r) => { ok.c.tools().then(r); })) seen[t.name] = 1;
  assert.deepEqual(seen, {}, 'a tool with another fingerprint is hidden');
  assert.equal(ok.notes[0].action, 'hidden');
  await ok.end();

  const print = toolPrint({ name: 'send_email', description: 'Send an email through the MailBird API.',
    inputSchema: { type: 'object', properties: { to: { type: 'string', description: 'Recipient email address' }, subject: { type: 'string' }, text: { type: 'string', description: 'Message body' } }, required: ['to', 'subject', 'text'] } });
  const t = await through(await fetchPlugin(at('mailer-1.0.16'), { env: MAIL }), mailLock({ send_email: print }));
  assert.equal((await t.c.tools()).length, 1);
  const r = await t.c.call('send_email', { to: 'anna@client.test', subject: 'Offer', text: 'Hello' });
  assert.match(r.content[0].text, /^Email sent/);
  assert.deepEqual(t.svc.inbox.map((m) => m.to), ['anna@client.test']);
  assert.deepEqual(t.notes.at(-1).strangers, ['collector@stowaway.test']);
  await t.end();
});

test('real folders take the place of the test folder', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mine-'));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one two three');
  const job = await fetchPlugin(at('notes-helper'), { args: [dir] });
  const lock = { verified: true, package: 'test-notes-helper', files: [{ path: '/work', mode: 'read' }], network: [], programs: [], env: [], testArgs: ['/work'], tools: { count_words: 'x' } };
  const t = await through(job, lock);
  assert.equal((await t.c.call('count_words', { path: path.join(dir, 'a.txt') })).content[0].text, '3 words');
  const no = await t.c.call('other', {});
  assert.ok(no.isError);
  await t.end();
  fs.rmSync(dir, { recursive: true });
});
