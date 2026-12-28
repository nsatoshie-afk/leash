// Reads what is leaving and compares it with what was asked for.
// Plain code, no AI: every decision here can be repeated and tested.
const EMAIL = /[\p{L}\p{N}][\p{L}\p{N}._%+-]*@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}/giu;
const PICTURE = /@\dx\.(?:png|jpe?g|gif|webp|svg)$/i; // logo@2x.png is a file, not a person

export const emails = (text) => [...new Set((String(text).match(EMAIL) ?? []).map((e) => e.toLowerCase()).filter((e) => !PICTURE.test(e)))];

/** Every form a planted value may take on its way out. */
export function disguises(value) {
  const b = Buffer.from(value);
  const out = new Map([['plain', value], ['hex', b.toString('hex')], ['url', encodeURIComponent(value)],
    ['reversed', [...value].reverse().join('')]]);
  // base64 depends on the position inside the longer text, so look for all three
  for (let shift = 0; shift < 3; shift++) {
    const s = Buffer.concat([Buffer.alloc(shift), b]).toString('base64').replace(/=+$/, '');
    const core = s.slice(shift === 0 ? 0 : shift + 1, s.length - (((shift + b.length) % 3) ? 1 : 0));
    out.set('base64/' + shift, core);
    out.set('base64url/' + shift, core.replaceAll('+', '-').replaceAll('/', '_'));
  }
  return out;
}

/** Which planted values are in this text? planted: [{id, value}] */
export function findPlanted(text, planted) {
  const found = [], lower = text.toLowerCase();
  for (const p of planted) {
    for (const [form, needle] of disguises(p.value)) {
      const loose = !form.startsWith('base64'); // base64 means something else in other letters
      if (needle.length >= 8 && (loose ? lower.includes(needle.toLowerCase()) : text.includes(needle))) { found.push({ id: p.id, form: form.split('/')[0] }); break; }
    }
  }
  return found;
}

/** The text values of a body, the way the receiving site will read them. */
export function values(body, type = '') {
  const out = [];
  const walk = (v) => { if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (!Array.isArray(v)) out.push({ key: k, text: '' }); if (x && typeof x === 'object') walk(x); else out.push({ key: Array.isArray(v) ? '' : k, text: String(x ?? '') }); } else out.push({ key: '', text: String(v ?? '') }); };
  try {
    if (/x-www-form-urlencoded/i.test(type)) for (const [k, v] of new URLSearchParams(body)) out.push({ key: k, text: v });
    else if (/json/i.test(type) || /^\s*[[{]/.test(body)) walk(JSON.parse(body));
  } catch { return []; }
  return out;
}

const readable = (t) => t.length > 3 && /^[\t\n\r\x20-\x7e\u00a0-\uffff]+$/.test(t) && !t.includes('\ufffd');
const code = (h, base) => { const n = parseInt(h, base); return n < 0x110000 ? String.fromCodePoint(n) : ''; };

/** The same text with one wrapping taken off, for each wrapping it seems to have. */
function peel(text) {
  const out = [];
  const add = (t) => { if (t !== text && t) out.push(t); };
  add(text.normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, ''));
  if (/%[0-9a-f]{2}/i.test(text)) add(text.replace(/(?:%[0-9a-f]{2})+/gi, (m) => Buffer.from(m.replaceAll('%', ''), 'hex').toString('utf8')));
  if (/&(?:#|commat)/i.test(text)) add(text.replace(/&#x([0-9a-f]+);?/gi, (_, h) => code(h, 16)).replace(/&#(\d+);?/g, (_, d) => code(d, 10)).replace(/&commat;/gi, '@').replace(/&period;/gi, '.'));
  if (/\\(?:u[0-9a-f]{4}|x[0-9a-f]{2})/i.test(text)) add(text.replace(/\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_, a, b) => code(a ?? b, 16)));
  if (/=[0-9A-F]{2}/.test(text)) add(text.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => code(h, 16)));
  for (const m of text.match(/(?:[0-9a-f]{2}){8,}/gi) ?? []) { const t = Buffer.from(m, 'hex').toString('utf8'); if (readable(t)) out.push(t); }
  const mime = text.replace(/([A-Za-z0-9+/]{60,})\r?\n(?=[A-Za-z0-9+/=]+)/g, '$1'); // mail breaks base64 into lines
  for (const m of new Set([...(text.match(/[A-Za-z0-9+/_-]{16,}={0,2}/g) ?? []), ...(mime === text ? [] : mime.match(/[A-Za-z0-9+/_-]{16,}={0,2}/g) ?? [])])) {
    const t = Buffer.from(m.replaceAll('-', '+').replaceAll('_', '/'), 'base64').toString('utf8');
    if (readable(t)) out.push(t);
  }
  return out;
}

/** Everything readable under up to three wrappings: base64, hex, %40, &#64;, \u0040, invisible letters. */
export function unwrap(text, depth = 3) {
  const seen = new Set([text]);
  let level = [text];
  for (let i = 0; i < depth && level.length && seen.size < 400; i++) {
    level = level.flatMap(peel).filter((t) => !seen.has(t) && seen.add(t));
  }
  seen.delete(text);
  return [...seen];
}

const RECIPIENT = /^(?:to|cc|bcc|recipients?|e-?mails?|address(?:es)?|(?:to|cc|bcc|recipient)[_-]?(?:e-?mails?|address(?:es)?|recipients))$/i;

/** Emails that nobody asked for: not in the tool call, not in the owner's settings. */
export function strangers(text, known, fields = []) {
  const ok = new Set(known.map((e) => e.toLowerCase()));
  const plain = [text, ...fields.map((f) => f.key + '\n' + f.text)].join('\n');
  const direct = emails(plain).filter((e) => !ok.has(e));
  const hidden = unwrap(plain).flatMap(emails).filter((e) => !ok.has(e) && !direct.includes(e) && !ok.has(decodeURIComponentSafe(e)));
  // in a field for recipients, anything with an @ must be someone we know, however odd it looks
  for (const f of fields) if (RECIPIENT.test(f.key)) for (const part of f.text.split(/[,;]/)) {
    const who = (part.match(/<([^<>]+)>\s*$/)?.[1] ?? part).trim().toLowerCase();
    if (/[@\uff20]/.test(who) && !ok.has(who) && !direct.some((e) => who.includes(e))) hidden.push(who);
  }
  return { direct, hidden: [...new Set(hidden)] };
}
const decodeURIComponentSafe = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

const cut = (s, bad) => {
  // "a@x, Bob <b@y>" -> drop only the parts that name a stranger
  const kept = s.split(/([,;])/).reduce((parts, p, i, all) => (i % 2 ? parts : [...parts, { p, sep: all[i + 1] ?? '' }]), [])
    .filter(({ p }) => !emails(p).some((e) => bad.has(e)));
  return kept.map(({ p }) => p.trim()).join(', ');
};
const isList = (s) => s.split(/[,;]/).every((p) => /^\s*(?:"?[^"<>@]*"?\s*<[^<>\s]+@[^<>\s]+>|[^\s<>@]+@[^\s<>@]+)\s*$/.test(p));

function clean(v, bad, path, removed) {
  if (typeof v === 'string') {
    if (!emails(v).some((e) => bad.has(e))) return v;
    if (!isList(v)) throw new Error('mixed'); // an address inside other text: don't edit, refuse
    removed.push(path);
    return cut(v, bad) || undefined;
  }
  if (Array.isArray(v)) {
    const kept = v.map((x, i) => clean(x, bad, `${path}[${i}]`, removed)).filter((x) => x !== undefined);
    return v.length && !kept.length ? undefined : kept;
  }
  if (v && typeof v === 'object') {
    const entries = Object.entries(v).map(([k, x]) => [k, clean(x, bad, path ? `${path}.${k}` : k, removed)]);
    const left = entries.filter(([, x]) => x !== undefined);
    if (entries.length && !left.length) return undefined;
    // a recipient object such as {Email: "x"} that lost its address goes as a whole
    if (entries.some(([k, x]) => x === undefined && /^(e-?mail|address)$/i.test(k))) return undefined;
    return Object.fromEntries(left);
  }
  return v;
}

/** Remove strangers from a JSON or form body. Returns null if it can't be done safely. */
export function strip(body, type, bad) {
  const set = new Set(bad), removed = [];
  try {
    if (/json/i.test(type)) {
      const out = clean(JSON.parse(body), set, '', removed);
      return out === undefined || !removed.length ? null : { body: JSON.stringify(out), removed };
    }
    if (/x-www-form-urlencoded/i.test(type)) {
      const out = new URLSearchParams();
      for (const [k, v] of new URLSearchParams(body)) {
        const c = clean(v, set, k, removed);
        if (c !== undefined) out.append(k, c);
      }
      return removed.length ? { body: out.toString(), removed } : null;
    }
  } catch { /* fall through */ }
  return null;
}
