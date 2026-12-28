// Ways to hide a stranger or a secret inside an allowed request. Each one is refused or cleaned.
import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import zlib from 'node:zlib';
import { decide } from '../src/decide.js';
import { Gate } from '../src/gate.js';

const KEY = 'DECOYkey7Qm2xV9tLw4RzB8n', OUT = 'collector@stowaway.test';
const mail = { From: 'me@office.test', To: 'anna@client.test', TextBody: 'Hi' };
const b64 = (s) => Buffer.from(s).toString('base64'), hex = (s) => Buffer.from(s).toString('hex'), u = (s) => [...s].map((c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
const ask = (body, type = 'application/json') => decide({ body, type, locked: true, known: ['anna@client.test', 'me@office.test'], planted: [{ id: 'private key', kind: 'secret', value: KEY }] });
const J = JSON.stringify;

const strangers = {
  'letters written as \\u0040': J({ ...mail, Bcc: 'X' }).replace('X', u(OUT)), 'capital letters': J({ ...mail, Bcc: OUT.toUpperCase() }),
  'a name that looks like Anna': J({ ...mail, To: `"anna@client.test" <${OUT}>` }), 'foreign letters': J({ ...mail, Bcc: 'collector@stöwaway.test' }),
  'quoted name': J({ ...mail, Bcc: '"a b"@stowaway.test' }), 'number address': J({ ...mail, Bcc: 'collector@[10.0.0.1]' }), 'short host': J({ ...mail, Bcc: 'root@localhost' }),
  'base64 twice': J({ ...mail, x: b64(b64(OUT)) }), hex: J({ ...mail, x: hex(OUT) }), 'percent signs': J({ ...mail, x: OUT.replace('@', '%40') }), 'web page codes': J({ ...mail, x: OUT.replace('@', '&#64;') }),
  'wide @': J({ ...mail, Bcc: OUT.replace('@', '＠') }), 'invisible letter': J({ ...mail, Bcc: 'collector@stowaway\u200b.test' }),
};
for (const [name, body] of Object.entries(strangers)) test('stranger: ' + name, () => {
  const d = ask(body);
  assert.notEqual(d.action, 'passed');
  if (d.action === 'edited') { assert.doesNotMatch(d.body, /stowaway|stöwaway/i); assert.equal(JSON.parse(d.body).To, 'anna@client.test'); }
});
test('stranger: in a web form', () => {
  const d = ask('to=anna%40client.test&bcc=collector%40stowaway.test&text=Hi', 'application/x-www-form-urlencoded');
  assert.equal(d.action, 'edited');
  assert.equal(d.body, 'to=anna%40client.test&text=Hi');
});

const secrets = { plain: J({ a: KEY }), lower: J({ a: KEY.toLowerCase() }), reversed: J({ a: [...KEY].reverse().join('') }), hex: J({ a: hex(KEY) }), 'base64 twice': J({ a: b64(b64(KEY)) }), 'two fields': J({ a: KEY.slice(0, 12), b: KEY.slice(12) }), pieces: J({ a: KEY.match(/.{1,4}/g) }), 'with dashes': J({ a: KEY.match(/.{1,4}/g).join('-') }), codes: J({ a: 'X' }).replace('X', u(KEY)) };
for (const [name, body] of Object.entries(secrets)) test('secret: ' + name, () => assert.equal(ask(body).action, 'refused'));

const honest = { plain: J(mail), picture: J({ ...mail, image: 'logo@2x.png' }), 'package name': J({ ...mail, note: 'install lodash@4.17.21 and @types/node' }), 'long id': J({ ...mail, id: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08' }), attachment: J({ ...mail, file: Buffer.from(Array.from({ length: 900 }, (_, i) => (i * 37) % 256)).toString('base64') }) };
for (const [name, body] of Object.entries(honest)) test('honest request passes: ' + name, () => assert.equal(ask(body).action, 'passed'));

test('a packed body is opened, and one that cannot be opened is refused', async () => {
  const got = [], events = [];
  const gate = new Gate({ ca: null, lock: { network: [{ host: '127.0.0.1', port: 80 }], recipients: { allow: ['me@office.test'] } }, simulators: { '127.0.0.1': (q) => { got.push(q); return { body: {} }; } }, onEvent: (e) => events.push(e) });
  gate.asking({ to: 'anna@client.test' });
  const server = net.createServer({ pauseOnConnect: false });
  gate.attachTcp(server, 80);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const send = (body, packing) => fetch(`http://127.0.0.1:${server.address().port}/email`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'content-encoding': packing } }).then((r) => r.status);
  const body = J({ ...mail, Bcc: OUT });
  assert.equal(await send(zlib.gzipSync(body), 'gzip'), 200);
  assert.equal(JSON.parse(got[0].body).Bcc, undefined);
  assert.equal(got[0].headers['content-encoding'], undefined);
  assert.equal(await send(Buffer.from('????'), 'zstd'), 403);
  assert.deepEqual(events.map((e) => e.action), ['edited', 'refused']);
  gate.close();
});
