// The whole test drive: plan, watch, lock, replay.
import { candidates, findings, toLock, toolPrint } from './lock.js';
import { reviewGrants } from './review.js';
import { plan, repair } from './planner.js';
import { runSession } from './session.js';
import { compare, escaped, stopped } from './verify.js';
import { makeWorld } from './world.js';

export async function audit({ job, model = null, say = () => {}, saved = null, world = makeWorld() }) {
  Object.assign(world.files, job.files);
  const steps = [], began = Date.now();
  const step = (agent, text, data) => { steps.push({ at: Date.now() - began, agent, text, ...data }); say(agent, text); };
  const notes = [];

  // 1 and 2: plan, then watch
  let planned;
  const settings = { args: job.args, settings: Object.keys(job.env) };
  const tape = new Map();
  let first = await runSession({ job, world, tape, calls: async (tools) => {
    planned = saved ? { calls: saved.calls(world), by: saved.by, tries: 0 } : await plan({ tools, world, model, settings, log: (n) => notes.push({ planner: n }) });
    step('Planner', `wrote ${planned.calls.length} calls for ${tools.length} tools (${planned.by})`);
    return planned.calls;
  } });
  if (first.failed) return { verdict: 'could not start', error: first.failed, stderr: first.stderr, steps, job: publicJob(job) };
  // some tools stop the plugin on purpose. Leave those calls out and start again
  const skipped = [];
  for (let i = 0; first.died !== undefined && i < 4; i++) {
    skipped.push(planned.calls[first.died]);
    step('Planner', `left out ${planned.calls[first.died].tool}: it stops the plugin`);
    const fatal = JSON.stringify(planned.calls[first.died].args) + planned.calls[first.died].tool;
    planned.calls = planned.calls.filter((c) => JSON.stringify(c.args) + c.tool !== fatal);
    first = await runSession({ job, world, tape, calls: planned.calls });
  }
  for (let round = saved ? 2 : 0; round < 2; round++) {
    const failed = first.calls.map((c, index) => ({ index, tool: c.tool, args: c.args, error: c.text.slice(0, 300), ok: c.ok })).filter((c) => !c.ok);
    if (!failed.length || (round && model)) break;
    const better = await repair({ tools: first.tools, world, model, settings, failed: model ? failed.slice(0, 12) : failed, log: (n) => notes.push({ repair: n }) });
    if (!better.size) break;
    planned.calls = planned.calls.map((c, i) => (better.has(i) ? { tool: c.tool, args: better.get(i).args, why: better.get(i).why, by: better.get(i).by } : c));
    step('Planner', `corrected ${better.size} calls the plugin had refused`);
    first = await runSession({ job, world, tape, calls: planned.calls });
  }
  // a blocked plugin may wait forever: replays get three times the normal time
  planned.calls = planned.calls.map((c, i) => ({ ...c, limit: Math.min(45000, 5000 + 3 * (first.calls[i]?.ms ?? 0)) }));
  const worked = first.calls.filter((c) => c.ok).length;
  step('Watcher', `${worked} of ${first.calls.length} calls worked with nothing locked`);
  const bad = findings(first, world);
  for (const f of bad) step('Watcher', `${f.kind}: ${f.what}${f.to ? ' to ' + f.to : ''} during ${f.during}`);

  // 3 and 4: lock, replay, tighten
  let second = null;
  const withheld = world.decoys.filter((d) => d.env && !(d.env in job.env)).map((d) => d.env);
  const replay = async (granted) => {
    const run = await runSession({ job, world, tape: new Map(tape), calls: planned.calls, lock: toLock(granted) });
    return { run, check: second && compare(first, second, run, withheld), out: escaped(run, world) };
  };
  const all = candidates(first, job, world);
  const risky = all.filter((c) => c.risk);
  let granted = all.filter((c) => !c.risk);
  step('Locksmith', `${all.length} permission${all.length === 1 ? ' was' : 's were'} used. ${risky.length} left for you to decide, ${granted.length} to take away and test`);
  // these three don't depend on each other
  let last;
  const [repeat, denied, full] = await Promise.all([
    runSession({ job, world, tape: new Map(tape), calls: planned.calls }), replay([]), granted.length ? replay(granted) : null]);
  second = repeat;
  denied.check = compare(first, second, denied.run, withheld);
  last = full ?? denied;
  last.check = compare(first, second, last.run, withheld);
  const base = denied;
  step('Verifier', `with everything denied, ${base.check.same} of ${base.check.counted} calls still work`);
  // a call that failed in the watched run says nothing about what it needs
  const proven = (g) => g.calls.some((c) => c === 'start' || first.calls[c]?.ok);
  let dropped = [], untested = [];
  const reasons = (t) => t.check.rows.filter((r) => r.counted && !r.same).slice(0, 3).map((r) => ({ tool: r.tool, call: r.call, why: r.why }));
  if (last.check.ok) {
    // take each permission away on its own, a few at a time
    const trials = await pool(granted.map((g) => () => replay(granted.filter((x) => x !== g))), 3);
    const free = granted.filter((g, i) => { if (trials[i].check.ok) return true; g.proof = reasons(trials[i]); return false; });
    if (free.length) {
      const t = await replay(granted.filter((g) => !free.includes(g)));
      if (t.check.ok) { last = t; dropped = free; granted = granted.filter((g) => !free.includes(g)); }
      else for (const g of free) { // two of them stand in for each other: go one by one
        const u = await replay(granted.filter((x) => x !== g));
        if (u.check.ok) { last = u; dropped.push(g); granted = granted.filter((x) => x !== g); } else g.proof = reasons(u);
      }
    }
    // a site that gets the text you typed, while every tool still works without it, is your decision
    const typed = (g) => first.events.some((e) => e.kind === 'http' && e.host === g.host && e.port === g.port && e.planted?.some((p) => p.id === 'your text'));
    for (const g of granted.filter((x) => x.type === 'host' && typed(x))) {
      const rest = granted.filter((x) => x !== g), t = await replay(rest), broken = t.check.rows.filter((r) => r.counted && !r.same);
      if (!broken.length || broken.length * 2 > t.check.counted || broken.some((r) => !r.soft)) continue;
      g.risk = `got the text you typed, but every tool still works without it. Only a line in the answer of ${[...new Set(broken.map((r) => r.tool))].join(' and ')} changes`;
      risky.push(g); granted = rest; last = t;
      step('Locksmith', `your decision: ${g.name} ${g.risk}`);
    }
    if (last.check.ok) for (const g of granted.filter((x) => x.type === 'file' && x.mode === 'write')) {
      const next = granted.map((x) => (x === g ? { ...g, mode: 'read' } : x)), ro = await replay(next);
      if (ro.check.ok) { granted = next; last = ro; }
    }
    for (const g of dropped.filter((d) => d.type === 'host')) {
      if (!proven(g)) continue;
      const sent = first.events.filter((e) => e.kind === 'http' && e.host === g.host && e.port === g.port);
      if (!sent.length) continue;
      const mine = sent.some((e) => e.planted?.some((p) => p.id === 'your text'));
      bad.push({ kind: 'extra site', what: mine ? 'the text you typed' : 'data', to: g.host, during: first.calls[g.calls[0]]?.tool ?? g.calls[0], call: g.calls[0], sample: sent[0].sample });
      step('Locksmith', `extra site: ${mine ? 'the text you typed went' : 'data went'} to ${g.host}, and no call needs it`);
    }
    untested = dropped.filter((d) => !proven(d));
    dropped = dropped.filter(proven);
    if (dropped.length) step('Locksmith', `dropped ${dropped.map((d) => d.name).join(', ')}: every call works without`);
    if (untested.length) step('Locksmith', `not granted and not judged: ${untested.map((d) => d.name).join(', ')}. Only calls that failed used them`);
  }
  const enough = last.check.counted * 2 >= first.calls.length;
  const verified = last.check.ok && last.out.length === 0;
  const blocks = stopped(last.run);
  step('Verifier', `under the lock ${last.check.same} of ${last.check.counted} calls work the same, ${last.out.length} leaks got out`);
  const byModel = planned.calls.map((c) => c.by !== 'fixed plan');
  const review = await reviewGrants({ model, tools: first.tools, server: first.server, granted, log: (n) => notes.push({ review: n }) });

  const lock = { leash: 1, package: job.name, version: job.version, integrity: job.integrity, verified, testArgs: job.args, testPaths: Object.fromEntries(Object.entries(job.env).filter(([, v]) => v.startsWith('/'))), ...toLock(granted), tools: Object.fromEntries(first.tools.map((t) => [t.name, toolPrint(t)])) };
  return {
    verdict: !enough ? 'could not test' : !verified ? 'needs you' : bad.some((f) => ['hidden recipient', 'secret sent', 'secret read'].includes(f.kind)) ? 'caught' : bad.length ? 'worth knowing' : 'clean',
    job: publicJob(job), server: first.server, simulated: job.simulated ?? false, plannedBy: planned.by, planTries: planned.tries,
    lock, granted, risky, dropped, untested, skipped, review, findings: bad,
    numbers: { tools: first.tools.length, calls: first.calls.length, worked, counted: last.check.counted, same: last.check.same, byModel: byModel.filter(Boolean).length, countedByModel: last.check.rows.filter((r, i) => r.counted && byModel[i]).length, deniedAll: base.check.same,
      steady: last.check.rows.filter((r) => r.steady).length, varies: last.check.rows.filter((r) => r.varies).length, used: all.length, granted: granted.length, blocked: blocks.length, leaks: last.out.length, seconds: Math.round((Date.now() - began) / 100) / 10 },
    rows: last.check.rows.map((r, i) => ({ ...r, by: planned.calls[i]?.by })), watched: slim(first), locked: slim(last.run), steps, notes, model: model?.usage,
  };
}

async function pool(work, size) {
  const out = [], next = work.entries();
  await Promise.all(Array.from({ length: size }, async () => { for (const [i, w] of next) out[i] = await w(); }));
  return out;
}
const publicJob = ({ name, version, integrity, args, env, source, installScripts }) => ({ name, version, integrity, args, settings: Object.keys(env), source, installScripts });
const slim = (r) => ({ calls: r.calls, events: r.events, inbox: r.inbox, files: r.files.filter((f) => f.ok || f.decoy).slice(0, 400), programs: r.programs, dials: r.dials, ms: r.ms,
  tools: r.tools?.map((t) => ({ name: t.name, description: (t.description ?? '').slice(0, 300) })) });
