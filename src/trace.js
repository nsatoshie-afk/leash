// Reads the system call log: which files were opened, changed or missing,
// which programs were started and which addresses were dialled.
import fs from 'node:fs';
import path from 'node:path';

const CALLS = 'open,openat,openat2,creat,execve,connect,unlink,unlinkat,rename,renameat,renameat2,mkdir,mkdirat,chdir';
export const traceArgs = (log) => ['strace', '-f', '-qq', '-ttt', '-s', '1024', '-e', 'trace=' + CALLS, '-e', 'signal=none', '-o', log];

const HEAD = /^(\d+)\s+(\d+\.\d+)\s+(?:<\.\.\. (\w+) resumed>)?(.*)$/;
const text = (s) => Buffer.from(s.replace(/\\([0-7]{1,3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))).replace(/\\(["\\])/g, '$1'), 'latin1').toString('utf8');

export function readTrace(file, startCommand, startDir = '/home/user') {
  const out = { files: [], programs: [], dials: [] };
  if (!fs.existsSync(file)) return out;
  const half = new Map(), cwd = new Map();
  let started = false;
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = HEAD.exec(raw);
    if (!m) continue;
    const pid = m[1], at = Math.round(Number(m[2]) * 1000);
    let line = m[4];
    if (line.endsWith('<unfinished ...>')) { half.set(pid, line.slice(0, -16)); continue; }
    if (m[3]) { line = (half.get(pid) ?? '') + line; half.delete(pid); }
    const c = /^(\w+)\((.*)\)\s+= (-?\d+|\?)(?: (E\w+))?/.exec(line);
    if (!c) continue;
    const [, call, args, result, error] = c;
    const strings = [...args.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => text(x[1]));
    if (call === 'execve') {
      if (error) continue;
      // everything before the plugin's own start is the sandbox being built
      if (!started) { if (strings[0] === startCommand || strings[1] === startCommand) { started = true; continue; } continue; }
      out.programs.push({ at, program: strings[0], args: strings.slice(1, 8) });
      continue;
    }
    if (!started) continue;
    if (call === 'connect') {
      const port = /sin6?_port=htons\((\d+)\)/.exec(args), ip = /inet_addr\("([^"]+)"\)|inet_pton\(AF_INET6, "([^"]+)"/.exec(args);
      if (port && ip) out.dials.push({ at, ip: ip[1] ?? ip[2], port: Number(port[1]), error: error === 'EINPROGRESS' ? undefined : error });
      continue;
    }
    if (call === 'chdir') { if (!error) cwd.set(pid, strings[0]); continue; }
    const p = strings[0];
    if (!p) continue;
    const full = path.posix.resolve(cwd.get(pid) ?? startDir, p);
    const writes = /^(unlink|rename|mkdir|creat)/.test(call) || /O_(WRONLY|RDWR|CREAT|TRUNC|APPEND)/.test(args);
    out.files.push({ at, path: full, mode: writes ? 'write' : 'read', ok: !error, error, folder: /O_DIRECTORY/.test(args) || call.startsWith('mkdir') || undefined, made: (call.startsWith('mkdir') && !error) || undefined });
    if (/^rename/.test(call) && strings[1]) out.files.push({ at, path: path.posix.resolve(cwd.get(pid) ?? startDir, strings[1]), mode: 'write', ok: !error, error });
  }
  return out;
}

/** Paths that belong to the system or to the plugin itself, not to the person. */
export const isOwn = (p) => /^\/(usr|bin|sbin|lib|lib64|lib32|etc|proc|dev|sys|opt|plugin)(\/|$)/.test(p) || p === '/' || /^\/tmp(\/|$)/.test(p);
