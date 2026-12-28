// Fetches a plugin from npm into its own folder. Install scripts never run.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const SPEC = /^(@[a-z0-9~._-]+\/)?[a-z0-9~._-]+(@[a-z0-9.^~*+-]+)?$/i;
export const store = () => process.env.LEASH_HOME ?? path.join(os.homedir(), '.leash');

function program(folder, name, want) {
  const root = path.join(folder, 'node_modules', name);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const bins = typeof pkg.bin === 'string' ? { [name.split('/').pop()]: pkg.bin } : pkg.bin ?? {};
  const file = bins[want] ?? bins[name.split('/').pop()] ?? Object.values(bins)[0] ?? pkg.main;
  if (!file) throw new Error(`${name} has no program to start`);
  const entry = path.posix.join('/plugin/node_modules', name, file);
  return { pkg, entry };
}

/** spec: "name" or "name@version" from npm, or a local folder with a package.json. */
export async function fetchPlugin(spec, { args = [], env = {}, bin } = {}) {
  if (/^[./]/.test(spec)) {
    const folder = path.resolve(spec), pkg = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
    const file = typeof pkg.bin === 'string' ? pkg.bin : Object.values(pkg.bin ?? {})[0] ?? pkg.main ?? 'index.js';
    return { name: pkg.name, version: pkg.version, source: 'local folder', folder, entry: path.posix.join('/plugin', file), args, env, installScripts: [] };
  }
  if (!SPEC.test(spec)) throw new Error('not a package name: ' + spec);
  const name = spec.replace(/(.)@.*$/, '$1');
  const { stdout } = await exec('npm', ['view', spec, 'version', '--json'], { timeout: 30000 });
  const found = JSON.parse(stdout), version = Array.isArray(found) ? found.at(-1) : found;
  const folder = path.join(store(), 'plugins', `${name.replace('/', '+')}@${version}`);
  if (!fs.existsSync(path.join(folder, 'done'))) {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'package.json'), '{"private":true}');
    await exec('npm', ['install', `${name}@${version}`, '--ignore-scripts', '--no-audit', '--no-fund', '--prefix', folder], { timeout: 170000, maxBuffer: 1 << 24 });
    fs.writeFileSync(path.join(folder, 'done'), '');
  }
  const tree = JSON.parse(fs.readFileSync(path.join(folder, 'package-lock.json'), 'utf8')).packages;
  const { entry } = program(folder, name, bin);
  return { name, version, source: 'npm', integrity: tree['node_modules/' + name]?.integrity, folder, entry, args, env,
    installScripts: Object.entries(tree).filter(([, p]) => p.hasInstallScript).map(([k]) => k.replace(/^.*node_modules\//, '')), parts: Object.keys(tree).length - 1 };
}
