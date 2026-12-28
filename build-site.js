#!/usr/bin/env node
// Turns recorded results into the data files the site reads. Changes no numbers.
import fs from 'node:fs';
import path from 'node:path';
const here = import.meta.dirname, from = path.join(here, 'results'), to = path.join(here, 'site/data');
fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { recursive: true });
fs.mkdirSync(path.join(here, 'site/engine'), { recursive: true });
for (const f of ['decide.js', 'inspect.js']) fs.copyFileSync(path.join(here, 'src', f), path.join(here, 'site/engine', f));
const order = JSON.parse(fs.readFileSync(path.join(here, 'plugins.json'))).map((p) => p.id ?? p.spec.replace(/^@/, '').replace(/@[^@]*$/, '').replace('/', '-'));
const list = [];
for (const id of order) {
  const file = path.join(from, id + '.json');
  if (!fs.existsSync(file)) continue;
  const r = JSON.parse(fs.readFileSync(file));
  const slim = (c) => ({ ...c, text: c.text.slice(0, 500), changed: c.changed.map((x) => x.path) });
  const events = (run) => run.events.filter((e) => e.kind !== 'lookup').map(({ sample, ...e }, i) => ({ ...e, sample: e.strangers?.length || e.planted?.length || i < 6 ? sample : undefined })).slice(0, 60);
  fs.writeFileSync(path.join(to, id + '.json'), JSON.stringify({ ...r, notes: undefined, model: undefined,
    watched: r.watched && { calls: r.watched.calls.map(slim), events: events(r.watched), inbox: r.watched.inbox },
    locked: r.locked && { calls: r.locked.calls.map(slim), events: events(r.locked), inbox: r.locked.inbox } }));
  list.push({ id, what: r.what, name: r.job.name, version: r.job.version, simulated: !!r.simulated, verdict: r.verdict, error: r.error, numbers: r.numbers, plannedBy: r.plannedBy, ranAt: r.ranAt, ranOn: r.ranOn,
    findings: (r.findings ?? []).map(({ sample, ...f }) => f), risky: (r.risky ?? []).map(({ name, risk }) => ({ name, risk })) });
}
const real = list.filter((r) => !r.simulated && r.numbers && ['clean', 'worth knowing', 'caught'].includes(r.verdict)), sum = (k) => real.reduce((n, r) => n + r.numbers[k], 0);
const total = { real: real.length, left: list.filter((r) => !r.simulated && !real.includes(r)).map((r) => ({ name: r.name, id: r.id, verdict: r.verdict, why: r.verdict !== 'needs you' ? 'which could not be tested on that machine' : (r.risky ?? []).some((x) => /text you typed/.test(x.risk)) ? 'which sends text you type to its usage-data site, so Leash asks you first' : 'which can’t save its notes until you give it a folder', numbers: r.numbers })), tested: list.filter((r) => !r.simulated).length, counted: sum('counted'), same: sum('same'), easy: sum('deniedAll'), used: sum('used'), granted: sum('granted'),
  // same can mean: the very same text, the same apart from times and ids, or an answer that changes on every run
  exact: sum('steady'), varies: real.reduce((n, r) => n + (r.numbers.varies ?? 0), 0),
  // who wrote the counted calls, so a run without the model can't pass as one with it
  byModel: real.reduce((n, r) => n + (r.numbers.countedByModel ?? 0), 0), models: [...new Set(real.filter((r) => r.numbers.byModel).map((r) => r.plannedBy))], fixedOnly: real.filter((r) => !r.numbers.byModel).map((r) => r.name) };
fs.writeFileSync(path.join(to, 'index.json'), JSON.stringify({ total, list }));
// the README quotes the same numbers, so it can't go stale
const readme = path.join(here, 'README.md');
const line = `**${total.same} of ${total.counted} working calls gave the same result under the lock, across ${total.real} test drives of real plugins from npm.** ${total.counted - total.easy} of those calls break without a permission. The other ${total.easy} work with everything denied, so they are the easy part. “Same” means the same text in ${total.exact} calls and the same apart from times, numbers and ids in ${total.counted - total.exact - total.varies}.${total.varies ? ` In ${total.varies} the answer changes on every run, so we check that it works, reports no new problem and saves the same files.` : ''} The plugins needed ${total.granted} permissions in total.${total.byModel ? ` An AI model wrote ${total.byModel} of the ${total.counted} calls (${total.models.map((m) => `\`${m}\``).join(', ')}, a free model on OpenRouter).${total.fixedOnly.length ? ` The fixed plan, with no AI, wrote the rest: ${total.fixedOnly.map((n) => `\`${n}\``).join(', ')}.` : ''}` : ' These runs used the fixed test plan, with no AI model.'}${total.left.length ? ' Not in that count: ' + total.left.map((r) => `\`${r.name}\`, ${r.why}`).join('; ') + '.' : ''}`;
fs.writeFileSync(readme, fs.readFileSync(readme, 'utf8').replace(/<!-- NUMBERS -->[\s\S]*?<!-- \/NUMBERS -->/, () => `<!-- NUMBERS -->\n${line}\n<!-- /NUMBERS -->`));
console.log(total, list.map((l) => l.id + ': ' + l.verdict).join('\n'));
