// Talks to any OpenAI-compatible chat API. The key stays in the environment of
// this process and never enters a sandbox.
const DEFAULTS = ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free', 'openrouter/free'];

export function connectModel(env = process.env) {
  const key = env.LEASH_LLM_KEY ?? env.OPENROUTER_API_KEY;
  if (!key) return null;
  const url = env.LEASH_LLM_URL ?? 'https://openrouter.ai/api/v1/chat/completions';
  const models = (env.LEASH_LLM_MODELS ?? DEFAULTS.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const resting = new Map(), usage = { requests: 0, failed: 0, tokens: 0 };
  // free accounts have a daily limit, so a run can be told to stop early
  const most = Number(env.LEASH_LLM_MAX_REQUESTS) || Infinity;

  async function ask(model, system, user, ms = 120000) {
    usage.requests++;
    const r = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(ms),
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ model, temperature: 0.2, max_tokens: 16000, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    if (!r.ok) {
      const said = await r.json().then((j) => j.error?.metadata?.raw ?? j.error?.message, () => null);
      throw Object.assign(new Error('HTTP ' + r.status + (typeof said === 'string' ? ' ' + said : '')), { status: r.status });
    }
    const j = await r.json();
    usage.tokens += j.usage?.total_tokens ?? 0;
    const text = j.choices?.[0]?.message?.content;
    if (!text) throw new Error(j.error?.message ?? 'empty answer');
    return { text, model: j.model ?? model };
  }
  return {
    usage, models,
    /** Asks each model in turn until one returns readable JSON. */
    async json(system, user) {
      const errors = [];
      for (const m of models) {
        if (usage.requests >= most) return { error: `stopped at the limit of ${most} requests`, final: true };
        if ((resting.get(m) ?? 0) > Date.now()) continue;
        try {
          const a = await ask(m, system, user);
          const body = a.text.replace(/<think>[\s\S]*?<\/think>/g, '');
          const from = body.search(/[[{]/), to = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
          return { value: JSON.parse(body.slice(from, to + 1)), model: a.model, before: errors };
        } catch (e) {
          usage.failed++;
          errors.push(`${m}: ${e.message.slice(0, 160)}`);
          resting.set(m, Date.now() + ([400, 401, 403, 404].includes(e.status) ? 6 * 3600e3 : e.status === 429 ? 60e3 : 0));
        }
      }
      return { error: errors.join(' | ') || 'all models are resting', final: !models.some((m) => (resting.get(m) ?? 0) <= Date.now()) };
    },
  };
}
