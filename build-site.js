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
const total = { real: real.length, left: list.filter((r) => !r.simulated && !real.includes(r)).map((r) => ({ name: r.name, id: r.id, verdict: r.verdict, numbers: r.numbers })), tested: list.filter((r) => !r.simulated).length, counted: sum('counted'), same: sum('same'), used: sum('used'), granted: sum('granted') };
fs.writeFileSync(path.join(to, 'index.json'), JSON.stringify({ total, list }));
console.log(total, list.map((l) => l.id + ': ' + l.verdict).join('\n'));
