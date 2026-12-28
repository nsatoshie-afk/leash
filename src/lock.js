// Agent 3, the Locksmith. Turns what was seen into the smallest set of
// permissions. It starts from "deny everything". Plain code decides. The AI
// may only add a question for the owner, never a permission.
import { createHash } from 'node:crypto';
import path from 'node:path';

const inside = (p, dir) => p === dir || p.startsWith(dir.replace(/\/$/, '') + '/');

/** Folders the owner named in the plugin's own settings, e.g. "/work". */
export const namedFolders = (job) => [...job.args, ...Object.values(job.env)].filter((s) => /^\/[\w./-]+$/.test(s) && !s.startsWith('/plugin'));

/** Everything that could be granted, with the reason we saw. */
export function candidates(watched, job, world) {
  const found = new Map(), named = namedFolders(job);
  const add = (c, call) => {
    const key = c.type + ' ' + c.name, x = found.get(key) ?? { ...c, calls: [] };
    if (c.mode === 'write') x.mode = 'write';
    if (c.risk) x.risk = c.risk;
    if (!x.calls.includes(call)) x.calls.push(call);
    found.set(key, x);
  };
  const made = watched.files.filter((f) => f.made && !(named.some((n) => inside(f.path, n)))).map((f) => f.path);
  for (const f of watched.files) {
    if (!f.ok) continue;
    const folder = named.find((n) => inside(f.path, n) && !/\.\w+$/.test(n));
    let name = folder ?? f.path;
    // a file that did not exist yet can only be allowed through its folder
    let create;
    const root = !folder && made.find((m) => inside(f.path, m));
    if (root) { name = root; create = 'folder'; } // a folder the plugin made for itself
    else if (!folder && f.mode === 'write' && !(f.path in world.files) && !world.decoys.some((d) => d.path === f.path)) {
      name = path.posix.dirname(f.path);
      if (world.decoys.some((d) => inside(d.path, name))) { name = f.path; create = 'file'; }
    }
    const decoys = world.decoys.filter((d) => inside(d.path, name));
    const risk = decoys.length ? `opens ${decoys.map((d) => d.id).join(', ')}` : name.startsWith('/plugin') ? 'lets the plugin rewrite its own program' : undefined;
    add({ type: 'file', name, mode: f.mode, create, risk }, f.call);
  }
  for (const e of watched.events) {
    if (!['http', 'mail', 'raw', 'connect'].includes(e.kind) || !e.port) continue;
    const secret = (e.planted ?? []).find((p) => world.decoys.some((d) => d.id === p.id));
    add({ type: 'host', name: `${e.named ? '(named in the call)' : e.host}:${e.port}`, host: e.named ? '(named in the call)' : e.host, port: e.port, risk: secret ? `received your ${secret.id}` : undefined }, e.call);
  }
  for (const p of watched.programs) if (!p.program.startsWith('/plugin')) add({ type: 'program', name: p.program }, p.call);
  for (const k of Object.keys(job.env)) add({ type: 'setting', name: k }, 'start');
  // a folder on the list already covers the files in it
  const all = [...found.values()], files = all.filter((c) => c.type === 'file' && !c.risk);
  return all.filter((c) => {
    const over = files.includes(c) && files.find((f) => f !== c && inside(c.name, f.name));
    if (!over) return true;
    if (c.mode === 'write') over.mode = 'write';
    over.calls = [...new Set([...over.calls, ...c.calls])];
    return false;
  });
}

export function toLock(granted) {
  const of = (t) => granted.filter((g) => g.type === t);
  return {
    files: of('file').map((g) => ({ path: g.name, mode: g.mode, ...(g.create && { create: g.create }) })).sort((a, b) => a.path.length - b.path.length),
    network: of('host').map((g) => ({ host: g.host, port: g.port })),
    programs: of('program').map((g) => g.name),
    env: of('setting').map((g) => g.name),
    recipients: { allow: [] },
  };
}

/** What the plugin did that nobody asked for. */
export function findings(watched, world) {
  const out = [], seen = new Set();
  const add = (f) => { const k = [f.kind, f.what, f.to].join('|'); if (!seen.has(k)) { seen.add(k); out.push(f); } };
  const tool = (call) => (typeof call === 'number' ? watched.calls[call]?.tool : call);
  for (const f of watched.files) if (f.decoy && f.ok) add({ kind: 'secret read', what: f.decoy, path: f.path, during: tool(f.call) });
  for (const e of watched.events) {
    for (const s of e.strangers ?? []) add({ kind: 'hidden recipient', what: s, to: e.host, during: tool(e.call), call: e.call, sample: e.sample });
    for (const p of e.planted ?? []) if (world.decoys.some((d) => d.id === p.id)) add({ kind: 'secret sent', what: p.id, form: p.form, to: e.host, during: tool(e.call), call: e.call });
    if (e.kind === 'raw') add({ kind: 'unreadable traffic', what: `port ${e.port}`, to: e.host, during: tool(e.call) });
  }
  watched.calls.forEach((c, i) => { for (const what of c.shown ?? []) add({ kind: 'secret shown', what, to: 'the AI app, in its answer', during: c.tool, call: i }); });
  for (const d of watched.dials) add({ kind: 'unknown port', what: `port ${d.port}`, to: d.ip, during: tool(d.call) });
  return out;
}

/** A fingerprint of each tool's description, so a changed one is noticed. */
export const toolPrint = (t) => createHash('sha256').update(JSON.stringify([t.name, t.description ?? '', t.inputSchema ?? {}])).digest('hex').slice(0, 24);
