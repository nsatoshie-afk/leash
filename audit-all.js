#!/usr/bin/env node
// Audits the plugins in plugins.json. Usage: node audit-all.js [text to match] [--out folder]
// --replay runs the saved calls again, with no new AI requests.
// --list only prints which ones would run.
// --missing skips plugins that already have a run planned by an AI model.
import fs from 'node:fs';
import path from 'node:path';
import { audit } from './src/audit.js';
import { connectModel } from './src/model.js';
import { checkMachine } from './src/need.js';
import { fetchPlugin } from './src/package.js';
const want = process.argv[2]?.startsWith('--') ? undefined : process.argv[2];
const o = process.argv.indexOf('--out'), out = o > 0 ? process.argv[o + 1] : 'results';
fs.mkdirSync(out, { recursive: true });
checkMachine();
const model = connectModel();
// The calls of an earlier run, with that run's pretend names swapped for the new ones
const savedCalls = (r) => ({
  by: r.plannedBy,
  calls: (world) => r.watched.calls.map((c, i) => {
    const text = JSON.stringify(c.args), [anna, ben] = world.people;
    return { tool: c.tool, why: 'saved call', by: r.rows[i]?.by ?? (r.numbers.byModel ? r.plannedBy : 'fixed plan'),
      args: JSON.parse(text.replace(/mark-[0-9a-f]{6}-[0-9a-f]{12}/g, world.marks[0].value).replace(/anna\.[0-9a-f]{6}@client\.test/g, anna).replace(/ben\.[0-9a-f]{6}@client\.test/g, ben)) };
  }),
});
const ids = [];
for (const p of JSON.parse(fs.readFileSync(new URL('./plugins.json', import.meta.url)))) {
  const id = p.id ?? p.spec.replace(/^@/, '').replace(/@[^@]*$/, '').replace('/', '-');
  if (want && !id.includes(want)) continue;
  if (process.argv.includes('--real') && p.simulated) continue;
  if (process.argv.includes('--simulated') && !p.simulated) continue;
  const file = path.join(out, id + '.json');
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : null, hadModel = before?.numbers?.byModel > 0;
  if (process.argv.includes('--missing') && (hadModel || p.simulated)) continue;
  if (process.argv.includes('--list')) { ids.push(id); continue; }
  console.log(`\n${id}`);
  try {
    const job = { ...await fetchPlugin(p.spec.startsWith('./') ? path.join(import.meta.dirname, p.spec) : p.spec, p), simulated: !!p.simulated, files: p.files };
    const again = process.argv.includes('--replay') && before?.watched && !p.simulated ? before : null;
    const r = await audit({ job, model: p.simulated || again ? null : model, saved: again && savedCalls(again), say: (a, t) => console.log(`  ${a.padEnd(10)}${t}`) });
    // the AI's opinion of a permission still stands if that permission is still asked for
    if (again?.review?.items?.length) r.review = { by: again.review.by, items: again.review.items.filter((x) => (r.granted ?? []).some((g) => g.name === x.name && g.type === x.type)) };
    for (const n of r.notes ?? []) console.log('  note ' + JSON.stringify(n).slice(0, 700));
    console.log(`  => ${r.verdict} ${JSON.stringify(r.numbers ?? r.error)}`);
    // a run where the model failed never replaces an earlier good one
    if (before?.numbers && !p.simulated && model && !again && !(r.numbers?.byModel > 0)) { console.log('  the model did not answer, so the earlier run is kept'); continue; }
    fs.writeFileSync(file, JSON.stringify({ id, what: p.what, note: p.note, ranAt: new Date().toISOString(), ranOn: process.env.GITHUB_RUN_ID ? 'github run ' + process.env.GITHUB_RUN_ID : 'build machine', ...r, ...(again && { callsFrom: again.callsFrom ?? { ranAt: again.ranAt, ranOn: again.ranOn } }) }));
  } catch (e) { console.log('  failed: ' + e.message.slice(0, 300)); }
}
if (process.argv.includes('--list')) console.log(JSON.stringify(ids));
else if (model) console.log(`\nmodel use: ${JSON.stringify(model.usage)}`);
