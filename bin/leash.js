#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { audit } from '../src/audit.js';
import { connectModel } from '../src/model.js';
import { checkMachine } from '../src/need.js';
import { fetchPlugin } from '../src/package.js';
import { run } from '../src/run.js';

const HELP = `leash audit <npm package or ./folder> [--env NAME=value] [--out folder] [-- plugin arguments]
    Test-drives a plugin with pretend data, writes a lock, proves it.
    Use /work as the folder in plugin arguments, for example:
    leash audit @modelcontextprotocol/server-filesystem -- /work

leash run --lock file.lock.json <same package> [-- plugin arguments]
    Runs the plugin with the lock on. Put this in your AI app's settings.

Set LEASH_LLM_KEY to let an AI model write the test calls. Without it a fixed plan is used.`;

const argv = process.argv.slice(2), cut = argv.indexOf('--');
const own = cut < 0 ? argv : argv.slice(0, cut), args = cut < 0 ? [] : argv.slice(cut + 1);
const opts = { env: {} }, rest = [];
for (let i = 0; i < own.length; i++) {
  if (own[i] === '--env') { const [k, ...v] = (own[++i] ?? '').split('='); opts.env[k] = v.join('='); }
  else if (['--out', '--lock', '--bin'].includes(own[i])) opts[own[i].slice(2)] = own[++i];
  else rest.push(own[i]);
}
const [verb, spec] = rest;
const stop = (m, code = 1) => { console.error(m); process.exit(code); };
if (!['audit', 'run'].includes(verb) || !spec) stop(HELP, verb ? 1 : 0);

try {
  checkMachine();
  if (verb === 'audit') {
    const job = await fetchPlugin(spec, { args, env: opts.env, bin: opts.bin });
    console.error(`${job.name} ${job.version}`);
    const r = await audit({ job, model: connectModel(), say: (a, t) => console.error(`  ${a.padEnd(10)}${t}`) });
    const base = path.join(opts.out ?? '.', `${job.name.replace(/^@/, '').replace('/', '-')}-${job.version}`);
    fs.mkdirSync(path.dirname(base), { recursive: true });
    fs.writeFileSync(base + '.report.json', JSON.stringify(r, null, 1));
    if (r.lock) fs.writeFileSync(base + '.lock.json', JSON.stringify(r.lock, null, 2) + '\n');
    console.error(`\n${r.verdict.toUpperCase()}  ${r.error ?? base + '.lock.json'}`);
    if (r.stderr?.trim()) console.error('  the plugin said: ' + r.stderr.trim().split('\n').slice(-6).join('\n    '));
    const TYPE = { file: 'folder or file', host: 'website', program: 'program', setting: 'your setting' };
    for (const g of r.granted ?? []) console.error(`  allowed   ${TYPE[g.type]} ${g.name}${g.proof?.[0] ? `. Without it, ${g.proof[0].tool} fails` : ''}`);
    for (const g of r.risky ?? []) console.error(`  your call ${TYPE[g.type]} ${g.name}: it ${g.risk}`);
    process.exitCode = { clean: 0, caught: 2, 'worth knowing': 2, 'needs you': 3 }[r.verdict] ?? 4;
  } else {
    if (!opts.lock) stop('leash run needs --lock file.lock.json');
    const lock = JSON.parse(fs.readFileSync(opts.lock, 'utf8'));
    const env = { ...Object.fromEntries(lock.env.filter((k) => process.env[k]).map((k) => [k, process.env[k]])), ...opts.env };
    await run({ job: await fetchPlugin(spec, { args, env, bin: opts.bin }), lock,
      note: (e) => console.error(`leash: ${e.action} ${e.kind} ${e.host ?? ''}: ${e.reason ?? ''} ${(e.strangers ?? []).join(', ')}`) });
  }
} catch (e) { stop('leash: ' + e.message); }
