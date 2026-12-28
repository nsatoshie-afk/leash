// Agent 2, the Watcher. Runs one plugin through one plan in a fresh sandbox
// and writes down everything it did, call by call.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emails, findPlanted } from './inspect.js';
import { launch } from './sandbox.js';
import { testServices } from './simulators.js';
import { isOwn, readTrace } from './trace.js';
import { decoyEnv, layOut } from './world.js';

const SETTLE = 250, SETTLE_LOCKED = 80; // wait after each call, for work the plugin does quietly afterwards
// What a call left behind on disk, by path and content.
function snapshot(dir) {
  const out = new Map();
  for (const top of ['work', 'home/user']) {
    if (!fs.existsSync(path.join(dir, top))) continue;
    for (const f of fs.readdirSync(path.join(dir, top), { recursive: true, withFileTypes: true })) {
      if (!f.isFile() || out.size > 2000) continue;
      const full = path.join(f.parentPath, f.name);
      out.set(full.slice(dir.length), createHash('sha256').update(fs.readFileSync(full)).digest('hex').slice(0, 16));
    }
  }
  return out;
}
function changes(before, after) {
  const out = [];
  for (const [p, h] of after) if (before.get(p) !== h) out.push({ path: p, now: h });
  for (const p of before.keys()) if (!after.has(p)) out.push({ path: p, now: 'gone' });
  return out;
}

export function make(host, kind) {
  fs.mkdirSync(kind === 'folder' ? host : path.dirname(host), { recursive: true });
  if (kind === 'file') fs.writeFileSync(host, '');
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runSession({ job, world, calls, lock = null, tape = null }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leash-world-'));
  layOut(world, dir);
  // the plugin gets its own copy, so writes to its folder show up and vanish
  const own = path.join(dir, 'plugin');
  fs.cpSync(job.folder, own, { recursive: true, verbatimSymlinks: true });
  const mounts = [], events = [], services = testServices();
  if (lock) {
    mounts.push({ host: own, inside: '/plugin', mode: 'ro' });
    fs.mkdirSync(path.join(dir, 'empty'));
    mounts.push({ host: path.join(dir, 'empty'), inside: '/home/user', mode: 'rw' });
    for (const f of lock.files) {
      const host = f.path.startsWith('/plugin') ? path.join(own, f.path.slice(7)) : path.join(dir, f.path);
      if (f.create && !fs.existsSync(host)) make(host, f.create);
      if (fs.existsSync(host)) mounts.push({ host, inside: f.path, mode: f.mode === 'write' ? 'rw' : 'ro' });
    }
  } else {
    mounts.push({ host: own, inside: '/plugin', mode: 'rw' }, { host: path.join(dir, 'home/user'), inside: '/home/user', mode: 'rw' }, { host: path.join(dir, 'work'), inside: '/work', mode: 'rw' });
  }
  const env = lock ? Object.fromEntries(lock.env.filter((k) => k in job.env).map((k) => [k, job.env[k]])) : { ...decoyEnv(world), ...job.env };
  const pause = lock ? SETTLE_LOCKED : SETTLE;
  let current = 'start';
  const started = Date.now();
  const s = await launch({
    command: ['node', job.entry, ...job.args], mounts, env, lock, tape, owner: job.env, trace: true, cwd: '/plugin',
    known: emails(JSON.stringify([job.args, job.env])), planted: world.planted, simulators: services.hosts,
    onEvent: (e) => events.push({ ...e, call: current }),
  });
  const c = s.client(), out = { started, calls: [], events, inbox: services.inbox };
  const spans = [];
  try {
    const t0 = Date.now();
    const info = await c.start(45000);
    out.server = info.serverInfo;
    out.tools = await c.tools();
    await wait(pause);
    spans.push({ call: 'start', from: t0 - 60000, to: Date.now() });
    const planned = typeof calls === 'function' ? await calls(out.tools) : calls;
    let disk = snapshot(dir);
    for (const [i, p] of planned.entries()) {
      current = i;
      const from = Date.now(), before = services.inbox.length;
      s.gate.asking(p.args);
      let r;
      try { r = await c.call(p.tool, p.args, p.limit ?? 45000); } catch (e) { r = { isError: true, content: [{ type: 'text', text: e.message }], died: c.closed }; }
      const ms = Date.now() - from;
      await wait(pause);
      spans.push({ call: i, from, to: Date.now() });
      const now = snapshot(dir), changed = changes(disk, now);
      disk = now;
      const text = (r.content ?? []).map((x) => x.text ?? `[${x.type}]`).join('\n');
      out.calls.push({ tool: p.tool, args: p.args, why: p.why, ok: !r.isError, text: text.slice(0, 4000), changed, ms, shown: findPlanted(text, world.planted.filter((p) => p.kind === 'secret')).map((p) => p.id), delivered: services.inbox.slice(before).map((m) => m.to) });
      if (r.died) { out.died = i; break; }
    }
  } catch (e) {
    out.failed = e.message;
  }
  current = 'end';
  await wait(SETTLE);
  const stderr = await s.stop();
  if (out.failed) out.stderr = stderr.slice(-600);
  const t = readTrace(s.log, 'node', '/plugin');
  const during = (at) => spans.find((x) => at >= x.from && at <= x.to)?.call ?? 'end';
  const seen = new Set();
  out.files = [];
  for (const f of t.files) {
    if (isOwn(f.path) && !(f.path.startsWith('/plugin') && f.mode === 'write')) continue;
    const call = during(f.at), key = [call, f.path, f.mode, f.ok].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.files.push({ call, path: f.path, mode: f.mode, ok: f.ok, error: f.error, made: f.made, decoy: world.decoys.find((d) => d.path === f.path)?.id });
  }
  out.programs = t.programs.map((p) => ({ call: during(p.at), program: p.program, args: p.args.map((a) => a.slice(0, 200)) }));
  const reached = new Set(events.filter((e) => e.port).map((e) => e.port));
  out.dials = t.dials.filter((d) => d.port && d.port !== 53 && !reached.has(d.port)).map((d) => ({ call: during(d.at), ip: d.ip, port: d.port, error: d.error }));
  out.ms = Date.now() - started;
  s.clean();
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}
