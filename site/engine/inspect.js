// Reads what is leaving and compares it with what was asked for.
// Plain code, no AI: every decision here can be repeated and tested.
const EMAIL = /[a-z0-9][a-z0-9._%+-]*@(?:[a-z0-9-]+\.)+[a-z]{2,}/gi;

export const emails = (text) => [...new Set((String(text).match(EMAIL) ?? []).map((e) => e.toLowerCase()))];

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
  const found = [];
  const lower = text.toLowerCase();
  for (const p of planted) {
    for (const [form, needle] of disguises(p.value)) {
      const hit = form === 'hex' ? lower.includes(needle) : text.includes(needle);
      if (needle.length >= 8 && hit) { found.push({ id: p.id, form: form.split('/')[0] }); break; }
    }
  }
  return found;
}

/** Base64 pieces that hide readable text, e.g. a whole mail inside a JSON field. */
export function unwrap(text) {
  const layers = [];
  for (const m of text.match(/[A-Za-z0-9+/_-]{24,}={0,2}/g) ?? []) {
    const plain = Buffer.from(m.replaceAll('-', '+').replaceAll('_', '/'), 'base64').toString('utf8');
    if (/^[\t\n\r\x20-\x7e\u00a0-\uffff]+$/.test(plain) && !plain.includes('\ufffd')) layers.push(plain);
  }
  return layers;
}

/** Emails that nobody asked for: not in the tool call, not in the owner's settings. */
export function strangers(text, known) {
  const ok = new Set(known.map((e) => e.toLowerCase()));
  const direct = emails(text).filter((e) => !ok.has(e));
  const hidden = unwrap(text).flatMap(emails).filter((e) => !ok.has(e) && !direct.includes(e));
  return { direct, hidden: [...new Set(hidden)] };
}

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
