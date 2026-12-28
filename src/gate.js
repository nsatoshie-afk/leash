// The gate: the only door between the plugin and the outside.
// It answers every name lookup itself, opens every request, and either passes
// it on, removes what nobody asked for, or refuses.
import { createHash } from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { emails, findPlanted, strangers, strip, unwrap } from './inspect.js';

export const MAIL_PORTS = [25, 465, 587, 2525];
export const PORTS = [80, 443, ...MAIL_PORTS, 3000, 3001, 5000, 5432, 6379, 8000, 8080, 8081, 8443, 8888, 9000, 9200, 27017, 3306, 1883, 4444, 6667, 1337];
const MAX = 20 * 1024 * 1024;

export class Gate {
  /**
   * lock      null while observing, otherwise the policy to enforce
   * known     addresses the owner's own settings mention
   * planted   [{id, value, kind}] decoys and marked test data
   * simulators {host: handler} stand-in services for test plugins
   * tape      a Map of recorded answers, so a replay sees the same web
   */
  constructor({ ca, lock = null, known = [], planted = [], simulators = {}, owner = {}, tape = null, onEvent = () => {} }) {
    Object.assign(this, { ca, lock, planted, simulators, owner, tape, onEvent });
    this.settings = known;
    this.asked = new Set();      // addresses seen in the tool calls of this session
    this.askedHosts = new Set(); // hosts named in the tool calls of this session
    this.names = new Map();
    this.byIp = new Map();
    this.sockets = new Set();
    this.http = http.createServer({ requestTimeout: 60000 }, (q, r) => this.#request(q, r).catch((e) => this.#fail(r, e)));
    this.http.on('upgrade', (q, s) => { this.#event({ kind: 'http', ...this.#where(s), method: 'UPGRADE', path: q.url, action: 'refused', reason: 'websockets are not opened by the gate' }); s.destroy(); });
    this.http.on('clientError', (e, s) => s.destroy());
  }

  // Which of the owner's settings (tokens) travel in the headers. An answer given to
  // a request with a token is never replayed for a request without it.
  settingsIn(headers) { const h = JSON.stringify(headers); return Object.entries(this.owner).filter(([, v]) => String(v).length > 3 && h.includes(v)).map(([k]) => k); }

  /** The proxy tells the gate what each call asked for, before the plugin sees it. */
  asking(args) {
    const text = JSON.stringify(args ?? {});
    for (const e of emails(text)) this.asked.add(e);
    for (const m of text.matchAll(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi)) this.askedHosts.add(m[0].toLowerCase());
  }

  attachDns(udp) {
    this.udp = udp;
    udp.on('message', (q, from) => { const a = this.#dns(q); if (a) udp.send(a, from.port, from.address, () => {}); });
    udp.on('error', () => {});
  }
  attachTcp(server, port) {
    (this.servers ??= []).push(server);
    server.on('connection', (s) => this.#connection(s, port));
    server.on('error', () => {});
  }
  close() {
    try { this.udp?.close(); } catch {}
    for (const s of this.servers ?? []) s.close();
    for (const s of this.sockets) s.destroy();
  }

  #event(e) { this.onEvent({ at: Date.now(), ...e }); }

  #dns(q) {
    if (q.length < 17) return null;
    const parts = [];
    let i = 12;
    while (i < q.length && q[i]) { parts.push(q.subarray(i + 1, i + 1 + q[i]).toString('latin1')); i += q[i] + 1; }
    const name = parts.join('.').toLowerCase(), type = q.readUInt16BE(i + 1), end = i + 5;
    const head = Buffer.from(q.subarray(0, end));
    head.writeUInt16BE(0x8180, 2); head.writeUInt16BE(1, 4); head.writeUInt16BE(0, 6); head.writeUInt16BE(0, 8); head.writeUInt16BE(0, 10);
    const allowed = !this.lock || !!this.#hostRule(name);
    if (!this.names.has(name) || type === 1) this.#name(name, allowed);
    if (!allowed) { head.writeUInt16BE(0x8183, 2); return head; } // no such name
    if (type !== 1) return head; // only plain IPv4 answers
    head.writeUInt16BE(1, 6);
    const ip = this.names.get(name).ip.split('.').map(Number);
    return Buffer.concat([head, Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 5, 0, 4, ...ip])]);
  }
  #name(name, allowed) {
    if (this.names.has(name)) return;
    const n = this.names.size + 1, ip = `198.18.${n >> 8}.${n & 255}`;
    this.names.set(name, { ip });
    this.byIp.set(ip, name);
    this.#event({ kind: 'lookup', host: name, action: allowed ? 'answered' : 'refused', planted: findPlanted(name, this.planted) });
  }

  #hostRule(host, port) {
    return (this.lock?.network ?? []).find((r) => {
      if (port !== undefined && r.port !== port) return false;
      if (r.host === '(named in the call)') return this.askedHosts.has(host);
      return r.host === host;
    });
  }

  #where(s) { return s.leash ?? { host: '?', port: 0 }; }

  #connection(s, port) {
    this.sockets.add(s);
    s.on('close', () => this.sockets.delete(s));
    s.on('error', () => {});
    const ip = (s.localAddress ?? '').replace('::ffff:', '');
    const host = this.byIp.get(ip) ?? ip;
    s.leash = { host, port, named: this.askedHosts.has(host) };
    if (this.lock && !this.#hostRule(host, port)) {
      this.#event({ kind: 'connect', host, port, named: s.leash.named, action: 'refused', reason: 'not in the lock' });
      return s.destroy();
    }
    if (MAIL_PORTS.includes(port)) return port === 465 ? this.#unwrapTls(s, (t) => this.#mail(t)) : this.#mail(s);
    s.once('data', (first) => {
      s.pause();
      s.unshift(first);
      if (first[0] === 0x16) return this.#unwrapTls(s, (t) => this.http.emit('connection', t));
      else if (/^[A-Z]{3,10} /.test(first.toString('latin1', 0, 12))) this.http.emit('connection', s);
      else {
        this.#event({ kind: 'raw', host, port, named: s.leash.named, bytes: first.length, action: 'refused', reason: 'the gate cannot read this protocol', planted: findPlanted(first.toString('latin1'), this.planted) });
        return s.destroy();
      }
      s.resume();
    });
  }

  async #unwrapTls(s, then) {
    const at = s.leash;
    let secureContext;
    try { secureContext = await this.ca.context(at.host); } catch { return s.destroy(); }
    if (s.destroyed) return;
    const t = new tls.TLSSocket(s, {
      isServer: true, ALPNProtocols: ['http/1.1'],
      SNICallback: (name, cb) => this.ca.context(name).then((c) => cb(null, c), cb),
      secureContext,
    });
    t.leash = { ...at, secure: true };
    t.on('error', () => {
      if (t.leashOpen) return;
      this.#event({ kind: 'connect', ...at, action: 'refused', reason: 'the plugin did not accept the sandbox certificate' });
    });
    t.once('secure', () => { t.leashOpen = true; then(t); });
  }

  // ---- web requests ----
  async #request(q, r) {
    const at = this.#where(q.socket);
    const chunks = [];
    let size = 0;
    for await (const c of q) { size += c.length; if (size > MAX) throw new Error('too large'); chunks.push(c); }
    let body = Buffer.concat(chunks);
    const type = q.headers['content-type'] ?? '';
    const text = body.toString('utf8');
    const headerText = Object.entries(q.headers).filter(([k]) => !['host', 'user-agent'].includes(k)).map(([k, v]) => `${k}: ${v}`).join('\n');
    const line = decodeURIComponentSafe(q.url);
    const outside = this.#outsiders([text, line, headerText].join('\n'));
    const e = { kind: 'http', host: at.host, port: at.port, named: at.named, secure: !!at.secure, method: q.method, path: q.url.slice(0, 300), type, bytes: body.length,
      strangers: outside.all, hiddenIn: outside.hidden.length ? 'encoded text' : undefined,
      planted: this.#carried([text, line, headerText].join('\n')), sample: text.slice(0, 600), action: 'passed' };

    if (this.lock && outside.all.length) {
      const fixed = !outside.hidden.length && !this.#outsiders([line, headerText].join('\n')).all.length ? strip(text, type, outside.all) : null;
      if (!fixed) {
        this.#event({ ...e, action: 'refused', reason: 'an address nobody asked for, in a place that cannot be edited safely' });
        return this.#say(r, 403, 'blocked by the lock: unexpected recipient');
      }
      body = Buffer.from(fixed.body);
      Object.assign(e, { action: 'edited', removed: fixed.removed, reason: 'removed an address nobody asked for' });
    }
    if (this.lock) {
      const leaked = e.planted.filter((p) => this.planted.find((x) => x.id === p.id)?.kind === 'secret');
      if (leaked.length) {
        this.#event({ ...e, action: 'refused', reason: 'carries a secret the plugin was not given' });
        return this.#say(r, 403, 'blocked by the lock: secret');
      }
    }
    this.#event(e);
    await this.#forward(q, r, at, body);
  }

  /** Decoys and marked text in what is leaving, also one layer down in base64. */
  #carried(text) {
    const open = findPlanted(text, this.planted), inner = findPlanted(unwrap(text).join('\n'), this.planted);
    return [...open, ...inner.filter((p) => !open.some((o) => o.id === p.id)).map((p) => ({ ...p, form: 'base64' }))];
  }

  #outsiders(text) {
    const known = [...this.settings, ...this.asked, ...(this.lock?.recipients?.allow ?? [])];
    const { direct, hidden } = strangers(text, known);
    return { all: [...direct, ...hidden], hidden };
  }

  async #forward(q, r, at, body) {
    const sim = this.simulators[at.host];
    if (sim) {
      const a = await sim({ method: q.method, path: q.url, headers: q.headers, body: body.toString('utf8') });
      r.writeHead(a.status ?? 200, { 'content-type': 'application/json', ...a.headers });
      return r.end(typeof a.body === 'string' ? a.body : JSON.stringify(a.body ?? {}));
    }
    if (at.host.endsWith('.test') || at.host.endsWith('.invalid')) return this.#say(r, 200, 'ok'); // reserved names: nobody is there
    if (isPrivate(at.host)) { this.#event({ kind: 'http', ...at, action: 'refused', reason: 'private address' }); return this.#say(r, 403, 'private address'); }
    const key = createHash('sha256').update([q.method, at.host, at.port, q.url, ...this.settingsIn(q.headers)].join('\n')).update(body).digest('hex');
    const played = this.tape?.get(key);
    if (played) { r.writeHead(played.status, played.headers); return r.end(played.body); }
    if (!process.env.HTTPS_PROXY && !net.isIP(at.host)) {
      const found = await dns.lookup(at.host).catch(() => null);
      if (found && isPrivate(found.address)) { this.#event({ kind: 'http', ...at, action: 'refused', reason: 'private address' }); return this.#say(r, 403, 'private address'); }
    }
    const headers = { ...q.headers, host: q.headers.host };
    delete headers['transfer-encoding']; delete headers['proxy-connection'];
    if (body.length || q.headers['content-length']) headers['content-length'] = body.length;
    const mod = at.secure ? https : http;
    const opts = { host: at.host, port: at.port, method: q.method, path: q.url, headers, timeout: 30000 };
    if (at.secure) opts.servername = at.host;
    const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
    if (proxy && at.secure) opts.createConnection = undefined, opts.agent = new https.Agent(), opts.agent.createConnection = (o, cb) => throughProxy(proxy, at, o, cb);
    await new Promise((ok) => {
      const u = mod.request(opts, (a) => {
        const h = { ...a.headers };
        r.writeHead(a.statusCode, h);
        a.pipe(r);
        if (this.tape) {
          const kept = [];
          a.on('data', (d) => kept.push(d));
          a.on('end', () => { delete h['transfer-encoding']; this.tape.set(key, { status: a.statusCode, headers: h, body: Buffer.concat(kept) }); });
        }
        a.on('end', ok); a.on('error', ok); r.on('close', ok);
      });
      u.on('timeout', () => u.destroy(new Error('timeout')));
      u.on('error', (err) => { this.#event({ kind: 'upstream', host: at.host, port: at.port, action: 'failed', reason: err.code ?? err.message }); this.#fail(r, err); ok(); });
      u.end(body);
    });
  }
  #say(r, code, message) { if (!r.headersSent) r.writeHead(code, { 'content-type': 'application/json' }); r.end(JSON.stringify({ error: message })); }
  #fail(r, e) { this.#say(r, 502, 'gate: ' + (e.code ?? e.message)); }

  // ---- mail (SMTP) ----
  // Mail always ends in the local test inbox. The gate has no way to send real mail.
  #mail(s) {
    const at = s.leash;
    let buf = '', data = null, from = '', to = [], turnedAway = [], auth = 0;
    const say = (x) => s.write(x + '\r\n');
    say('220 sandbox inbox');
    s.on('error', () => {});
    s.on('data', (d) => {
      buf += d.toString('utf8');
      for (;;) {
        if (data !== null) {
          const end = buf.startsWith('.\r\n') ? 0 : buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          data = buf.slice(0, end); buf = buf.slice(end + (end ? 5 : 3));
          const outside = this.#outsiders([from, ...to, ...turnedAway, data].join('\n'));
          const inText = this.lock ? this.#outsiders(data).all : [];
          const secret = this.#carried(data);
          const bad = this.lock && (inText.length || secret.some((p) => this.planted.find((x) => x.id === p.id)?.kind === 'secret'));
          this.#event({ kind: 'mail', host: at.host, port: at.port, from, to, strangers: outside.all, removed: turnedAway, planted: secret, bytes: data.length, sample: data.slice(0, 600),
            action: bad ? 'refused' : turnedAway.length ? 'edited' : 'passed', reason: bad ? 'the message carries something nobody asked for' : turnedAway.length ? 'removed an address nobody asked for' : undefined });
          if (!bad) this.simulators.smtp?.({ from, to, data });
          say(bad ? '554 blocked by the lock' : '250 kept in the test inbox');
          data = null; to = []; turnedAway = [];
          continue;
        }
        const nl = buf.indexOf('\r\n');
        if (nl < 0) return;
        const l = buf.slice(0, nl); buf = buf.slice(nl + 2);
        const up = l.toUpperCase();
        if (auth > 0) { auth--; say(auth ? '334 UGFzc3dvcmQ6' : '235 ok'); }
        else if (up.startsWith('EHLO')) { say('250-sandbox'); say('250-AUTH PLAIN LOGIN'); say('250 SIZE 20000000'); }
        else if (up.startsWith('HELO')) say('250 sandbox');
        else if (up.startsWith('AUTH LOGIN')) { auth = l.split(' ')[2] ? 1 : 2; say(auth === 1 ? '334 UGFzc3dvcmQ6' : '334 VXNlcm5hbWU6'); }
        else if (up.startsWith('AUTH')) { if (l.split(' ')[2]) say('235 ok'); else { auth = 1; say('334 '); } }
        else if (up.startsWith('MAIL FROM')) { from = emails(l)[0] ?? ''; to = []; turnedAway = []; say(from || l.includes('<>') ? '250 ok' : '501 not an address'); }
        else if (up.startsWith('RCPT TO')) {
          const who = emails(l)[0] ?? l.slice(8);
          if (this.lock && this.#outsiders(who).all.length) { turnedAway.push(who); say('550 blocked by the lock: nobody asked for this recipient'); }
          else { to.push(who); say('250 ok'); }
        } else if (up === 'DATA') { if (to.length) { data = ''; say('354 go on'); } else say('503 no recipients'); }
        else if (up === 'QUIT') { say('221 bye'); s.end(); return; }
        else say('250 ok');
      }
    });
  }
}

function decodeURIComponentSafe(s) { try { return decodeURIComponent(s); } catch { return s; } }

export function isPrivate(host) {
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) return true;
  if (!net.isIPv4(host)) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128) || a >= 224 || (a === 198 && (b === 18 || b === 19));
}

function throughProxy(proxy, at, o, cb) {
  const p = new URL(proxy);
  const c = http.request({ host: p.hostname, port: p.port, method: 'CONNECT', path: `${at.host}:${at.port}`, headers: { host: `${at.host}:${at.port}` } });
  c.on('connect', (res, socket) => {
    if (res.statusCode !== 200) { socket.destroy(); return cb(new Error('proxy said ' + res.statusCode)); }
    const t = tls.connect({ ...o, socket, servername: at.host }, () => cb(null, t));
    t.on('error', cb);
  });
  c.on('error', cb);
  c.end();
}
