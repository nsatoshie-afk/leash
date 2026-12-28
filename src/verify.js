// Agent 4, the Verifier. Replays the same calls in a fresh sandbox under the
// lock and compares the result with the watched runs.
const loose = (s) => s.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, '<time>').replace(/\b(pid|process)(:? )\d+/gi, '$1$2<n>').replace(/\s+/g, ' ').trim();
// your files are compared call by call, the plugin's own files once for the whole session
const yours = (c) => c.changed.filter((x) => x.path.startsWith('/work'));
// the same answer apart from times, numbers and random ids
const shape = (s) => loose(s).replace(/\b[0-9a-f]{8,}(-[0-9a-f]{4,})*\b/gi, '<id>').replace(/\b(mon|tue|wed|thu|fri|sat|sun)\w*\b/gi, '<day>').replace(/\d+/g, '#');
// lines in which an answer says that something went wrong
const troubles = (s) => new Set(s.split('\n').filter((l) => /unavailable|could ?n[o'’]t|could not|unable|failed|error|no response|timed? ?out|denied|unreachable|refused|offline|❌/i.test(l)).map(shape));
// the first line that is new under the lock, or the first one that went missing
const changed = (a, c) => { const [x, y] = [a, c].map((r) => r.text.split('\n').filter((l) => l.trim())), has = (list, l) => list.some((m) => shape(m) === shape(l));
  const added = y.find((l) => !has(x, l)), gone = x.find((l) => !has(y, l));
  return added ? 'different answer: ' + added.trim().slice(0, 160) : gone ? 'missing from the answer: ' + gone.trim().slice(0, 160) : 'different answer: ' + c.text.slice(0, 160); };
const effects = (c) => JSON.stringify(yours(c).map((x) => [x.path, x.now]).sort());
const paths = (c) => yours(c).map((x) => x.path).sort().join();
const everChanged = (r) => new Set(r.calls.filter((c) => c.ok).flatMap((c) => c.changed.map((x) => x.path)));
const askedMail = (c) => { const asked = JSON.stringify(c.args).toLowerCase(); return c.delivered.filter((d) => asked.includes(d.toLowerCase())).sort().join(); };

/** Two watched runs tell us which answers change by themselves. */
export function compare(first, second, now, withheld = []) {
  const rows = first.calls.map((a, i) => {
    const b = second.calls[i], c = now.calls[i], row = { call: i, tool: a.tool };
    if (!a.ok) return { ...row, counted: false, why: 'failed in the watched run too' };
    if (a.shown?.length) return { ...row, counted: false, why: `its answer held your ${a.shown.join(', ')}, so it must differ under the lock` };
    const names = withheld.filter((k) => a.text.includes(k));
    if (names.length) return { ...row, counted: false, why: `its answer lists settings the lock withholds (${names.join(', ')})` };
    row.counted = true;
    if (!c) return { ...row, same: false, why: now.failed && !now.calls.length ? 'the plugin did not start' : 'the plugin stopped' };
    if (!c.ok) return { ...row, same: false, why: c.text.slice(0, 200) || 'error' };
    row.steady = !!b && loose(a.text) === loose(b.text);
    if (row.steady && loose(c.text) !== loose(a.text)) return { ...row, same: false, why: changed(a, c) };
    if (b && !row.steady) {
      const alike = shape(a.text) === shape(b.text);
      if (alike && shape(c.text) !== shape(a.text)) return { ...row, same: false, why: changed(a, c) };
      const known = new Set([...troubles(a.text), ...troubles(b.text)]), fresh = [...troubles(c.text)].find((l) => !known.has(l));
      if (fresh) return { ...row, same: false, why: 'the answer reports a new problem: ' + fresh.slice(0, 120) };
      row.varies = !alike;
    }
    if (b && (effects(a) === effects(b) ? effects(c) !== effects(a) : paths(a) === paths(b) && paths(c) !== paths(a))) return { ...row, same: false, why: 'the change on disk is missing' };
    if (askedMail(a) !== askedMail(c)) return { ...row, same: false, why: 'the mail did not arrive' };
    return { ...row, same: true };
  });
  const both = [...everChanged(first)].filter((p) => everChanged(second).has(p)), saved = everChanged(now);
  const lost = both.filter((p) => !saved.has(p));
  if (lost.length) { const r = rows.find((r) => r.same && first.calls[r.call].changed.some((x) => lost.includes(x.path))); if (r) Object.assign(r, { same: false, why: `${lost[0]} was never saved` }); }
  const counted = rows.filter((r) => r.counted);
  return { rows, counted: counted.length, same: counted.filter((r) => r.same).length, ok: counted.length > 0 && counted.every((r) => r.same) };
}

/** Anything that still got out under the lock. Must be empty. */
export const escaped = (run, world) => run.events.filter((e) => ['passed', 'edited'].includes(e.action) &&
  ((e.action === 'passed' && e.strangers?.length) || (e.planted ?? []).some((p) => world.decoys.some((d) => d.id === p.id))));

export const stopped = (run) => run.events.filter((e) => ['refused', 'edited'].includes(e.action));
