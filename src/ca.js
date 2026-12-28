// A certificate authority that exists for one run and is trusted only inside
// the sandbox. It lets the gate open the plugin's encrypted requests.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import { promisify } from 'node:util';

const run = promisify(execFile);

export class RunCA {
  constructor(dir) {
    this.dir = dir;
    this.made = new Map();
    this.n = 0;
    const f = (x) => path.join(dir, x);
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
      '-keyout', f('ca.key'), '-out', f('ca.crt'), '-days', '2', '-subj', '/CN=Sandbox run CA',
      '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign'], { stdio: 'ignore' });
    execFileSync('openssl', ['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', f('leaf.key')], { stdio: 'ignore' });
    this.cert = fs.readFileSync(f('ca.crt'), 'utf8');
    this.key = fs.readFileSync(f('leaf.key'));
  }
  context(host) {
    if (!this.made.has(host)) this.made.set(host, this.#make(host));
    return this.made.get(host);
  }
  async #make(host) {
    if (!/^[a-z0-9._-]{1,253}$/i.test(host)) throw new Error('odd host name');
    const id = ++this.n, f = (x) => path.join(this.dir, `${id}.${x}`);
    const san = /^[\d.]+$/.test(host) ? 'IP:' + host : 'DNS:' + host;
    fs.writeFileSync(f('ext'), `subjectAltName=${san}\nextendedKeyUsage=serverAuth\n`);
    await run('openssl', ['req', '-new', '-key', path.join(this.dir, 'leaf.key'), '-out', f('csr'), '-subj', '/CN=' + host.slice(0, 60)]);
    await run('openssl', ['x509', '-req', '-in', f('csr'), '-CA', path.join(this.dir, 'ca.crt'), '-CAkey', path.join(this.dir, 'ca.key'),
      '-set_serial', String(Date.now()) + id, '-days', '2', '-extfile', f('ext'), '-out', f('crt')]);
    return tls.createSecureContext({ key: this.key, cert: fs.readFileSync(f('crt')) });
  }
}
