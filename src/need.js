// The four Linux tools we lean on. Said plainly, before anything starts.
import fs from 'node:fs';
import path from 'node:path';

const TOOLS = { bwrap: 'bubblewrap', strace: 'strace', ip: 'iproute2', openssl: 'openssl', unshare: 'util-linux' };

export function missing(PATH = process.env.PATH ?? '') {
  const has = (t) => PATH.split(':').some((d) => { try { fs.accessSync(path.join(d, t), fs.constants.X_OK); return true; } catch { return false; } });
  return Object.keys(TOOLS).filter((t) => !has(t)).map((t) => TOOLS[t]);
}
export function checkMachine() {
  if (process.platform !== 'linux') throw new Error('this needs Linux. On Windows, run it inside WSL.');
  const gone = missing();
  if (gone.length) throw new Error(`missing on this machine: ${gone.join(', ')}. Install with: sudo apt install ${gone.join(' ')}`);
}
