// Everyday use: sits between your AI app and the plugin, with the lock on.
//   AI app  <->  leash run  <->  plugin in its sandbox
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { emails } from './inspect.js';
import { toolPrint } from './lock.js';
import { launch } from './sandbox.js';
import { make } from './session.js';

/** Turns the test folders in the lock into the real folders given on the command line. */
export function realMounts(lock, args, env = {}) {
  return lock.files.map((f) => {
    const i = (lock.testArgs ?? []).findIndex((t) => f.path === t || f.path.startsWith(t + '/'));
    const setting = Object.entries(lock.testPaths ?? {}).find(([, v]) => v === f.path || path.dirname(v) === f.path);
    let host = f.path, inside = f.path;
    if (i >= 0) {
      if (!args[i]) throw new Error(`the lock expects a folder as argument ${i + 1}`);
      host = inside = path.resolve(args[i]) + f.path.slice(lock.testArgs[i].length);
    } else if (setting) {
      // the plugin was given a file path in a setting; its folder is what the lock opens
      if (!env[setting[0]]) throw new Error(`the lock expects the setting ${setting[0]}`);
      host = inside = f.path === setting[1] ? path.resolve(env[setting[0]]) : path.dirname(path.resolve(env[setting[0]]));
    } else if (f.path.startsWith('/home/user')) host = os.homedir() + f.path.slice(10);
    if (f.create && !fs.existsSync(host)) make(host, f.create);
    return { host, inside, mode: f.mode === 'write' ? 'rw' : 'ro' };
  }).filter((m) => fs.existsSync(m.host));
}

export async function run({ job, lock, input = process.stdin, output = process.stdout, simulators = {}, note = () => {} }) {
  if (!lock.verified) throw new Error('this lock was never verified. Run "leash audit" first.');
  if (lock.package !== job.name) throw new Error(`the lock is for ${lock.package}, not ${job.name}`);
  const env = {};
  for (const k of lock.env) if (job.env[k] !== undefined) env[k] = job.env[k];
  const s = await launch({
    command: ['node', job.entry, ...job.args], cwd: '/plugin', env, lock, owner: env,
    mounts: [{ host: job.folder, inside: '/plugin', mode: 'ro' }, ...realMounts(lock, job.args, job.env)],
    known: emails(JSON.stringify([job.args, env])), simulators,
    planted: Object.entries(process.env).filter(([k, v]) => /KEY|TOKEN|SECRET|PASSWORD/i.test(k) && v.length >= 12 && !(k in env)).map(([id, value]) => ({ id, value, kind: 'secret' })),
    onEvent: (e) => { if (e.action === 'refused' || e.action === 'edited') note(e); },
  });
  const lists = new Set();
  readline.createInterface({ input }).on('line', (l) => {
    let m;
    try { m = JSON.parse(l); } catch { return; }
    if (m.method === 'tools/list') lists.add(m.id);
    if (m.method === 'tools/call') {
      s.gate.asking(m.params?.arguments); // the gate learns what was asked before the plugin does
      if (!lock.tools[m.params?.name]) {
        return output.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: 'blocked by Leash: this tool was not there when the lock was made' }] } }) + '\n');
      }
    }
    s.stdin.write(l + '\n');
  }).on('close', () => s.stop().then(() => s.clean()));
  readline.createInterface({ input: s.stdout }).on('line', (l) => {
    let m;
    try { m = JSON.parse(l); } catch { return; }
    if (lists.delete(m.id) && m.result?.tools) {
      const changed = m.result.tools.filter((t) => lock.tools[t.name] !== toolPrint(t));
      for (const t of changed) note({ kind: 'tool', host: t.name, action: 'hidden', reason: lock.tools[t.name] ? 'its description changed since the lock was made' : 'it is new' });
      m.result.tools = m.result.tools.filter((t) => !changed.includes(t));
      l = JSON.stringify(m);
    }
    output.write(l + '\n');
  });
  return s;
}
