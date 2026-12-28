// The few Buffer features the engine uses, for browsers.
const enc = new TextEncoder(), dec = new TextDecoder();
class B extends Uint8Array {
  toString(form = 'utf8') {
    if (form === 'hex') return [...this].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (form.startsWith('base64')) {
      const s = btoa([...this].map((b) => String.fromCharCode(b)).join(''));
      return form === 'base64' ? s : s.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    }
    return dec.decode(this);
  }
  static from(v, form) {
    if (typeof v !== 'string') return new B(v);
    if (form === 'hex') return new B((v.match(/../g) ?? []).map((h) => parseInt(h, 16)));
    if (form !== 'base64') return new B(enc.encode(v));
    try { const c = v.replace(/=+$/, ''); return new B([...atob(c.slice(0, c.length % 4 === 1 ? -1 : undefined))].map((x) => x.charCodeAt(0))); } catch { return new B(0); }
  }
  static alloc(n) { return new B(n); }
  static concat(list) { return new B(list.flatMap((x) => [...x])); }
}
globalThis.Buffer ??= B;
