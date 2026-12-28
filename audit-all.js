#!/usr/bin/env node
// Audits the plugins in plugins.json. Usage: node audit-all.js [text to match] [--out folder]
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
for (const p of JSON.parse(fs.readFileSync(new URL('./plugins.json', import.meta.url)))) {
  const id = p.id ?? p.spec.replace(/^@/, '').replace(/@[^@]*$/, '').replace('/', '-');
  if (want && !id.includes(want)) continue;
  if (process.argv.includes('--real') && p.simulated) continue;
  if (process.argv.includes('--simulated') && !p.simulated) continue;
  console.log(`\n${id}`);
  try {
    const job = { ...await fetchPlugin(p.spec.startsWith('./') ? path.join(import.meta.dirname, p.spec) : p.spec, p), simulated: !!p.simulated, files: p.files };
    const r = await audit({ job, model: p.simulated ? null : model, say: (a, t) => console.log(`  ${a.padEnd(10)}${t}`) });
    fs.writeFileSync(path.join(out, id + '.json'), JSON.stringify({ id, what: p.what, note: p.note, ranAt: new Date().toISOString(), ranOn: process.env.GITHUB_RUN_ID ? 'github run ' + process.env.GITHUB_RUN_ID : 'build machine', ...r }));
    console.log(`  => ${r.verdict} ${JSON.stringify(r.numbers ?? r.error)}`);
  } catch (e) { console.log('  failed: ' + e.message.slice(0, 300)); }
}
