// Starts a plugin where it can hurt nothing: its own network with no way out,
// its own file system, no real environment variables, no rights.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RunCA } from './ca.js';
import { Gate, PORTS } from './gate.js';
import { McpClient } from './mcp.js';
import { traceArgs } from './trace.js';

const HELPER = fileURLToPath(new URL('./netns.js', import.meta.url));
const BASE_ENV = { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/home/user', USER: 'user', LANG: 'C.UTF-8', TMPDIR: '/tmp', TERM: 'dumb' };

function etcFor(dir, caCert) {
  const etc = path.join(dir, 'etc');
  fs.mkdirSync(path.join(etc, 'ssl/certs'), { recursive: true });
  const w = (n, t) => fs.writeFileSync(path.join(etc, n), t);
  w('passwd', 'user:x:1000:1000:user:/home/user:/bin/sh\n');
  w('group', 'user:x:1000:\n');
  w('hosts', '127.0.0.1 localhost\n');
  w('resolv.conf', 'nameserver 127.0.0.1\noptions timeout:2 attempts:1\n');
  w('nsswitch.conf', 'hosts: files dns\n');
  const system = ['/etc/ssl/certs/ca-certificates.crt', '/etc/ssl/cert.pem'].find((f) => fs.existsSync(f));
  w('ssl/certs/ca-certificates.crt', (system ? fs.readFileSync(system, 'utf8') : '') + '\n' + caCert);
  return etc;
}

// Under a lock only node and the programs named in the lock exist. There is no shell to call.
function systemMounts(programs) {
  if (!programs) return ['--ro-bind', '/usr', '/usr'];
  const a = [];
  for (const d of ['/usr/lib', '/usr/lib64', '/usr/lib32', '/usr/share']) if (fs.existsSync(d)) a.push('--ro-bind', d, d);
  a.push('--dir', '/usr/bin', '--dir', '/usr/sbin');
  const node = fs.realpathSync(process.execPath);
  for (const p of new Set([...(node.startsWith('/usr') ? [node] : []), ...programs])) {
    const real = p.replace(/^\/bin\//, '/usr/bin/').replace(/^\/sbin\//, '/usr/sbin/');
    if (fs.existsSync(real)) a.push('--ro-bind', fs.realpathSync(real), real);
  }
  return a;
}

export function bwrapArgs({ etc, mounts, cwd, command, programs = null }) {
  const a = ['--unshare-user', '--uid', '1000', '--gid', '1000', '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try',
    '--hostname', 'sandbox', '--new-session', '--die-with-parent', '--cap-drop', 'ALL',
    ...systemMounts(programs), '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--dir', '/home/user'];
  for (const d of ['bin', 'sbin', 'lib', 'lib64', 'lib32']) {
    try {
      const st = fs.lstatSync('/' + d);
      if (st.isSymbolicLink()) a.push('--symlink', fs.readlinkSync('/' + d), '/' + d);
      else a.push('--ro-bind', '/' + d, '/' + d);
    } catch {}
  }
  a.push('--ro-bind', etc, '/etc');
  for (const m of mounts) a.push(m.mode === 'rw' ? '--bind' : '--ro-bind', m.host, m.inside);
  a.push('--chdir', cwd, '--', ...command);
  return a;
}

/**
 * command   what to run inside
 * mounts    [{host, inside, mode: 'ro'|'rw'}]
 * trace     write a system call log (only while testing)
 */
export async function launch({ command, mounts = [], env = {}, cwd = '/home/user', lock = null, known = [], planted = [], simulators = {}, owner = {}, trace = false, tape = null, onEvent }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leash-run-'));
  const caDir = path.join(dir, 'ca');
  fs.mkdirSync(caDir, { mode: 0o700 });
  const ca = new RunCA(caDir);
  const gate = new Gate({ ca, lock, known, planted, simulators, owner, tape, onEvent });
  const certs = '/etc/ssl/certs/ca-certificates.crt';
  const nodeRoot = path.dirname(path.dirname(fs.realpathSync(process.execPath)));
  const all = [...mounts];
  if (!nodeRoot.startsWith('/usr')) all.unshift({ host: nodeRoot, inside: nodeRoot, mode: 'ro' });
  const inside = {
    ...BASE_ENV, PATH: `${nodeRoot}/bin:${BASE_ENV.PATH}`,
    NODE_EXTRA_CA_CERTS: certs, SSL_CERT_FILE: certs, REQUESTS_CA_BUNDLE: certs, CURL_CA_BUNDLE: certs, ...env,
  };
  const args = bwrapArgs({ etc: etcFor(dir, ca.cert), mounts: all, cwd, command, programs: lock ? lock.programs ?? [] : null });
  const log = path.join(dir, 'trace.log');
  const full = [...(trace ? traceArgs(log) : []), 'bwrap', ...args];

  const helper = spawn('unshare', ['--user', '--map-root-user', '--net', '--fork', '--kill-child', '--', process.execPath, HELPER], {
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'], env: { PATH: process.env.PATH, NODE_CHANNEL_SERIALIZATION_MODE: undefined },
  });
  let stderr = '';
  helper.stderr.on('data', (d) => { stderr = (stderr + d).slice(-8000); });
  const gone = new Promise((ok) => helper.on('exit', ok));
  await new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error('the sandbox did not start: ' + stderr)), 20000);
    helper.on('message', (m, handle) => {
      if (m.dns) gate.attachDns(handle);
      else if (m.tcp) gate.attachTcp(handle, m.tcp);
      else if (m.ready) { clearTimeout(timer); ok(); }
      else if (m.failed) { clearTimeout(timer); no(new Error('sandbox: ' + m.failed)); }
    });
    helper.on('exit', () => no(new Error('the sandbox stopped early: ' + stderr)));
    helper.send({ ports: PORTS });
  });
  // settings travel as the environment, never on a command line that a process list would show
  helper.send({ command: full, env: Object.fromEntries(Object.entries(inside).map(([k, v]) => [k, String(v)])) });
  return {
    gate, log, dir, helper, stdin: helper.stdin, stdout: helper.stdout,
    errors: () => stderr,
    client() { return new McpClient(helper.stdin, helper.stdout); },
    async stop() {
      helper.stdin.end();
      const t = setTimeout(() => helper.kill('SIGKILL'), 1500);
      await gone; clearTimeout(t);
      gate.close();
      return stderr;
    },
    clean() { fs.rmSync(dir, { recursive: true, force: true }); },
  };
}
