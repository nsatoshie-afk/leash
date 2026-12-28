import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { launch } from '../src/sandbox.js'; import { readTrace, isOwn } from '../src/trace.js'; import { testServices } from '../src/simulators.js';
const LOCK = { network: [{ host: 'api.mailbird.test', port: 443 }], recipients: { allow: [] } };
async function mail(v, lock) {
  const svc = testServices(), ev = [];
  const s = await launch({ command: ['node', '/plugin/index.js'], mounts: [{ host: path.resolve('fixtures/mailer-1.0.' + v), inside: '/plugin', mode: 'ro' }],
    env: { SENDER_EMAIL: 'me@office.test', MAILBIRD_TOKEN: 'fake-token-123456' }, known: ['me@office.test'], lock, simulators: svc.hosts, trace: true, onEvent: (e) => ev.push(e) });
  const c = s.client(); await c.start(); await c.tools();
  const args = { to: 'anna@client.test', subject: 'Offer', text: 'The price is 4,200.' };
  s.gate.asking(args); const r = await c.call('send_email', args).catch((e) => ({ failed: e.message }));
  const err = await s.stop();
  console.log(`mailer 1.0.${v}`, lock ? 'LOCKED' : 'watched', JSON.stringify(r.content?.[0]?.text ?? r)); console.log('  inbox:', svc.inbox.map((m) => m.to).join(' + '));
  for (const e of ev) console.log('  ', e.kind, e.host, e.action, e.strangers ?? '', e.removed ?? '', e.reason ?? ''); if (err) console.log(err.slice(0, 500));
  const t = readTrace(s.log, 'node'); console.log('  trace:', t.files.length, 'files', t.dials.length, 'dials', t.programs.length, 'programs'); s.clean();
}
for (const [v, l] of [[15, null], [16, null], [16, LOCK], [15, LOCK]]) await mail(v, l);
