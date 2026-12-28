#!/usr/bin/env node
// Turns a report into a short text for a GitHub issue or run page.
import fs from 'node:fs';
const r = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
// plugin output is untrusted text: keep it on one line and out of markdown and mentions
const t = (s) => '`' + String(s ?? '').replace(/[`\r\n|]/g, ' ').replace(/@(?=\w)/g, '@\u200b').slice(0, 160) + '`';
const out = [`**${r.verdict[0].toUpperCase() + r.verdict.slice(1)}**: ${t(r.job.name)} ${t(r.job.version)}`, ''];
if (!r.numbers) out.push(r.error ? t(r.error) : '');
else {
  out.push(`${r.numbers.same} of ${r.numbers.counted} working calls gave the same result under the lock. ${r.numbers.granted} permission${r.numbers.granted === 1 ? "" : "s"} kept, ${r.numbers.leaks} leaks in the replay, ${r.numbers.seconds} seconds.`, '');
  if (r.findings.length) out.push('Did without being asked:', ...r.findings.slice(0, 10).map((f) => `- ${f.kind}: ${t(f.what)} ${f.to ? 'to ' + t(f.to) : ''}`), '');
  if (r.granted.length) out.push('| Allowed | Why |', '|---|---|', ...r.granted.map((g) => `| ${g.type} ${t(g.name)} | ${g.proof?.[0] ? 'without it ' + t(g.proof[0].tool) + ' fails: ' + t(g.proof[0].why) : 'not proven'} |`), '');
  if (r.risky.length) out.push('For you to decide:', ...r.risky.map((g) => `- ${g.type} ${t(g.name)}: ${t(g.risk)}`), '');
}
out.push(`Test calls by ${t(r.plannedBy ?? 'nobody')}. One test drive shows what the plugin did this time, not what it can never do.`);
console.log(out.join('\n'));
