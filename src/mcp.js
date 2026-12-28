// A small MCP client over stdio (newline-delimited JSON-RPC).
import readline from 'node:readline';

export class McpClient {
  constructor(stdin, stdout) {
    this.stdin = stdin;
    this.next = 1;
    this.waiting = new Map();
    this.closed = false;
    this.noise = [];
    stdin.on('error', () => {});
    readline.createInterface({ input: stdout }).on('line', (l) => this.#line(l)).on('close', () => this.#close());
  }
  #line(line) {
    let m;
    try { m = JSON.parse(line); } catch { if (line.trim()) this.noise.push(line.slice(0, 200)); return; }
    if (m.method && m.id !== undefined) return this.#serverAsks(m);
    const w = this.waiting.get(m.id);
    if (!w) return;
    this.waiting.delete(m.id);
    clearTimeout(w.timer);
    m.error ? w.reject(Object.assign(new Error(m.error.message ?? 'error'), { rpc: m.error })) : w.resolve(m.result);
  }
  // The plugin may ask us for things (roots, sampling). We answer the minimum.
  #serverAsks(m) {
    if (m.method === 'ping') return this.#send({ jsonrpc: '2.0', id: m.id, result: {} });
    if (m.method === 'roots/list') return this.#send({ jsonrpc: '2.0', id: m.id, result: { roots: [] } });
    this.#send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'not supported' } });
  }
  #close() {
    this.closed = true;
    for (const w of this.waiting.values()) { clearTimeout(w.timer); w.reject(new Error('plugin exited')); }
    this.waiting.clear();
  }
  #send(m) { if (!this.closed) this.stdin.write(JSON.stringify(m) + '\n'); }
  request(method, params, ms = 30000) {
    if (this.closed) return Promise.reject(new Error('plugin exited'));
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error(`timed out after ${ms / 1000}s`)); }, ms);
      this.waiting.set(id, { resolve, reject, timer });
      this.#send({ jsonrpc: '2.0', id, method, params });
    });
  }
  async start(ms = 30000) {
    const info = await this.request('initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'leash', version: '0.1.0' },
    }, ms);
    this.#send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return info;
  }
  async tools() {
    const all = [];
    let cursor;
    do {
      const r = await this.request('tools/list', cursor ? { cursor } : {});
      all.push(...(r.tools ?? []));
      cursor = r.nextCursor;
    } while (cursor && all.length < 500);
    return all;
  }
  call(name, args, ms) { return this.request('tools/call', { name, arguments: args }, ms); }
}
