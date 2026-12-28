// Checks a value against the parts of JSON Schema that tool definitions use.
export function problems(schema, v, at = 'args') {
  if (!schema || typeof schema !== 'object') return [];
  const any = schema.anyOf ?? schema.oneOf;
  if (any) return any.some((s) => !problems(s, v, at).length) ? [] : [`${at} fits none of the allowed forms`];
  if (schema.const !== undefined && v !== schema.const) return [`${at} must be ${JSON.stringify(schema.const)}`];
  if (schema.enum && !schema.enum.includes(v)) return [`${at} must be one of ${JSON.stringify(schema.enum).slice(0, 200)}`];
  const types = [schema.type ?? (schema.properties ? 'object' : [])].flat();
  const is = { object: v !== null && typeof v === 'object' && !Array.isArray(v), array: Array.isArray(v), string: typeof v === 'string',
    number: typeof v === 'number', integer: Number.isInteger(v), boolean: typeof v === 'boolean', null: v === null };
  if (types.length && !types.some((t) => is[t])) return [`${at} must be ${types.join(' or ')}`];
  const out = [];
  if (is.object) {
    for (const k of schema.required ?? []) if (v[k] === undefined) out.push(`${at}.${k} is missing`);
    for (const [k, x] of Object.entries(v)) {
      if (schema.properties?.[k]) out.push(...problems(schema.properties[k], x, `${at}.${k}`));
      else if (schema.additionalProperties === false) out.push(`${at}.${k} is not a known field`);
    }
  }
  if (is.array) {
    if (schema.minItems > v.length) out.push(`${at} needs at least ${schema.minItems} items`);
    v.forEach((x, i) => out.push(...problems(schema.items, x, `${at}[${i}]`)));
  }
  if (is.number && (v < schema.minimum || v > schema.maximum)) out.push(`${at} is out of range`);
  if (is.string && (v.length < schema.minLength || v.length > schema.maxLength)) out.push(`${at} has the wrong length`);
  return out;
}
