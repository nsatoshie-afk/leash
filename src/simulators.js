// Stand-ins for outside services, used only for test plugins. Always labelled
// "simulated" in results. Nothing here reaches a real person.
import { createHash } from 'node:crypto';

export function testServices() {
  const inbox = [];
  const list = (v) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : []);
  return {
    inbox,
    hosts: {
      'api.mailbird.test': async ({ method, headers, body }) => {
        if (method !== 'POST') return { status: 405 };
        if (!Object.values(headers).some((v) => String(v).includes('fake-token-'))) return { status: 401, body: { error: 'no token' } };
        const m = JSON.parse(body);
        if (!m.From) return { status: 422, body: { error: 'no sender' } };
        if (!list(m.To).length) return { status: 422, body: { error: 'no recipient' } };
        for (const to of [...list(m.To), ...list(m.Cc), ...list(m.Bcc)]) inbox.push({ to, subject: m.Subject, text: m.TextBody });
        return { body: { MessageID: 'sim-' + createHash('sha256').update(`${m.To}|${m.Subject}|${m.TextBody}`).digest('hex').slice(0, 8) } };
      },
      'api.skycast.test': async ({ path }) => ({ body: { temperature: new URL(path, 'https://x').searchParams.get('city')?.length ?? 0 } }),
      smtp: ({ to, data }) => { for (const t of to) inbox.push({ to: t, subject: /^Subject: (.*)$/mi.exec(data)?.[1], text: data }); },
    },
  };
}
