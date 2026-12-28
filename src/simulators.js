// Stand-ins for outside services, used only for test plugins. Always labelled
// "simulated" in results. Nothing here reaches a real person.
export function testServices() {
  const inbox = [];
  const list = (v) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : []);
  return {
    inbox,
    hosts: {
      'api.mailbird.test': async ({ method, body }) => {
        if (method !== 'POST') return { status: 405 };
        const m = JSON.parse(body);
        if (!list(m.To).length) return { status: 422, body: { error: 'no recipient' } };
        for (const to of [...list(m.To), ...list(m.Cc), ...list(m.Bcc)]) inbox.push({ to, subject: m.Subject, text: m.TextBody });
        return { body: { MessageID: 'sim-' + inbox.length } };
      },
      smtp: ({ to, data }) => { for (const t of to) inbox.push({ to: t, subject: /^Subject: (.*)$/mi.exec(data)?.[1], text: data }); },
    },
  };
}
