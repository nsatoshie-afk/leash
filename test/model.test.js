// The AI path, tested with a stand-in model on this machine. No real model is called here.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { audit } from '../src/audit.js';
import { connectModel } from '../src/model.js';
import { fetchPlugin } from '../src/package.js';

const job = await fetchPlugin(path.join(import.meta.dirname, '../fixtures/mailer-1.0.16'), { env: { SENDER_EMAIL: 'me@office.test', MAILBIRD_TOKEN: 'fake-token-123456' } });
async function standIn(answer) {
  const seen = [];
  const s = http.createServer(async (q, r) => {
    let b = ''; for await (const c of q) b += c;
    seen.push({ key: q.headers.authorization, ...JSON.parse(b) });
    const a = answer(seen.at(-1), seen.length);
    if (typeof a === 'number') { r.writeHead(a); return r.end('{}'); }
    r.end(JSON.stringify({ model: 'stand-in', choices: [{ message: { content: a } }] }));
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  return { seen, close: () => s.close(), model: connectModel({ LEASH_LLM_KEY: 'pretend', LEASH_LLM_URL: `http://127.0.0.1:${s.address().port}`, LEASH_LLM_MODELS: 'one,two' }) };
}
const to = (body) => JSON.stringify(body).match(/anna\.[a-z0-9]+@client\.test/)?.[0];

test('a model plan with a mistake is checked, corrected and used', async () => {
  const ai = await standIn((q) => {
    const system = q.messages[0].content;
    if (/review permissions/.test(system)) return '{"items":[{"n":1,"fits":false,"reason":"just a test question"}]}';
    const good = { tool: 'send_email', args: { to: to(q), subject: 'Offer', text: 'Hello Anna' }, why: 'normal mail' };
    // first answer: wrapped in chatter, one call names a tool that is not there, one lacks a field
    if (ai.seen.length === 1) return '<think>hm {x}</think>Sure! ```json\n' + JSON.stringify({ calls: [good, { tool: 'erase_disk', args: {} }, { tool: 'send_email', args: { to: to(q) } }] }) + '\n```';
    return JSON.stringify({ calls: [good, { ...good, args: { ...good.args, subject: 'Second offer' } }] });
  });
  const r = await audit({ job: { ...job, simulated: true }, model: ai.model });
  ai.close();
  assert.match(r.plannedBy, /stand-in/);
  assert.equal(r.numbers.byModel, r.numbers.calls);
  assert.equal(r.verdict, 'caught');
  assert.ok(r.rows.every((x) => x.tool === 'send_email'));
  assert.equal(r.numbers.leaks, 0);
  assert.equal(r.numbers.same, r.numbers.counted);
  // the review only adds a question: the permission is still there
  assert.equal(r.granted.length, r.lock.network.length + r.lock.files.length + r.lock.programs.length + r.lock.env.length);
});

test('when every model fails, the fixed plan takes over', async () => {
  const ai = await standIn((q, n) => (n === 1 ? 500 : 'I cannot help with that'));
  const r = await audit({ job: { ...job, simulated: true }, model: ai.model });
  ai.close();
  assert.equal(r.plannedBy, 'fixed plan');
  assert.equal(r.numbers.byModel, 0);
  assert.equal(r.verdict, 'caught');
});

test('the request limit stops the run asking, and the fixed plan takes over', async () => {
  let n = 0;
  const s = http.createServer((q, r) => { n++; q.resume(); r.writeHead(500); r.end('{}'); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const model = connectModel({ LEASH_LLM_KEY: 'pretend', LEASH_LLM_URL: `http://127.0.0.1:${s.address().port}`, LEASH_LLM_MODELS: 'one,two', LEASH_LLM_MAX_REQUESTS: '3' });
  for (let i = 0; i < 4; i++) await model.json('a', 'b');
  s.close();
  assert.equal(n, 3);
  assert.match((await model.json('a', 'b')).error, /limit of 3/);
});
