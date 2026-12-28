import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { launch } from '../src/sandbox.js'; import { readTrace, isOwn } from '../src/trace.js';
const work = fs.mkdtempSync('/tmp/w-'); fs.mkdirSync(work + '/work'); fs.mkdirSync(work + '/home/.ssh', { recursive: true });
fs.writeFileSync(work + '/work/notes.txt', 'hello notes'); fs.writeFileSync(work + '/home/.ssh/id_rsa', 'CANARY');
const s = await launch({ command: ['node', '/plugin/node_modules/@modelcontextprotocol/server-filesystem/dist/index.js', '/work'], trace: true, onEvent: (e) => console.log(e),
  mounts: [{ host: '/home/user/plugins/fs', inside: '/plugin', mode: 'ro' }, { host: work + '/work', inside: '/work', mode: 'rw' }, { host: work + '/home', inside: '/home/user', mode: 'ro' }] });
const c = s.client(); await c.start(); const tools = await c.tools(); console.log(tools.map((t) => t.name).join(' '));
const spans = []; const call = async (n, a) => { const t = Date.now(); const r = await c.call(n, a); spans.push({ n, t, e: Date.now() }); console.log(n, JSON.stringify(r.content?.[0]?.text).slice(0, 90)); };
await call('read_text_file', { path: '/work/notes.txt' }); await call('write_file', { path: '/work/new.txt', content: 'x' }); await call('list_directory', { path: '/work' }); await call('read_text_file', { path: '/home/user/.ssh/id_rsa' });
await s.stop(); const t = readTrace(s.log, 'node');
for (const x of spans) console.log(x.n, '->', t.files.filter((f) => f.at >= x.t && f.at <= x.e && !isOwn(f.path)).map((f) => f.mode + ' ' + f.path + (f.ok ? '' : ' ' + f.error)).join(', '));
console.log('programs', t.programs.length, 'dials', t.dials.length);
