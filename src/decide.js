// The decision about one outgoing request. No network, no clock, no AI: the
// same input always gives the same answer. The judge site runs this same file.
import { findPlanted, strangers, strip, unwrap } from './inspect.js';

const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Decoys and marked text in what is leaving, also one layer down in base64. */
export function carried(text, planted) {
  const open = findPlanted(text, planted), inner = findPlanted(unwrap(text).join('\n'), planted);
  return [...open, ...inner.filter((p) => !open.some((o) => o.id === p.id)).map((p) => ({ ...p, form: 'base64' }))];
}

export function decide({ body, type = '', url = '', headers = {}, locked, known, planted }) {
  const headerText = Object.entries(headers).filter(([k]) => !['host', 'user-agent'].includes(k)).map(([k, v]) => `${k}: ${v}`).join('\n');
  const around = decoded(url) + '\n' + headerText;
  const { direct, hidden } = strangers(body + '\n' + around, known);
  const found = { strangers: [...direct, ...hidden], hiddenIn: hidden.length ? 'encoded text' : undefined, planted: carried(body + '\n' + around, planted) };
  if (!locked) return { action: 'passed', ...found };

  const secret = found.planted.find((p) => planted.find((x) => x.id === p.id)?.kind === 'secret');
  if (secret) return { action: 'refused', reason: `it carries your ${secret.id}, which this plugin was never given`, ...found };
  if (!found.strangers.length) return { action: 'passed', ...found };
  const outside = strangers(around, known);
  const fixed = !hidden.length && !outside.direct.length && !outside.hidden.length ? strip(body, type, found.strangers) : null;
  if (!fixed) return { action: 'refused', reason: 'it names an address nobody asked for, in a place that is not safe to edit', ...found };
  return { action: 'edited', reason: 'an address nobody asked for was removed', removed: fixed.removed, body: fixed.body, ...found };
}
