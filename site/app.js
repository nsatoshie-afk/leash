import './buffer.js';
const { decide } = await import('./engine/decide.js');
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const get = (id) => fetch(`data/${id}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });

// ---- the two recorded runs ----
const run = await get('test-mailer-1.0.16');
const pretty = (s) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };
function replay(locked) {
  const r = locked ? run.locked : run.watched, call = r.calls[0], e = r.events.find((x) => x.kind === 'http' && x.call === 0);
  const got = call.delivered.map((to) => `<span class="${to.includes('stowaway') ? 'stop' : 'go'}">${esc(to)}</span>`).join('');
  const body = esc(pretty(e.sample)).split('\n').map((l) => (e.strangers.some((s) => l.includes(esc(s))) ? (locked ? `<del>${l}</del>` : `<mark>${l}</mark>`) : l)).join('\n');
  $('#replay').innerHTML = `<div class="switch"><button aria-pressed="${!locked}">No lock</button><button aria-pressed="${locked}">Lock on</button></div>
    <div class="step"><b>You asked</b>Send an email to ${esc(call.args.to)}</div>
    <div class="step"><b>The plugin sent${locked ? ', and what the gate took out' : ''}</b><pre>${body}</pre></div>
    <div class="step"><b>Who got it</b><div class="inbox">${got}</div></div>
    <div class="step"><b>What the plugin told you</b>${esc(call.text)}</div>`;
  const [off, on] = $('#replay').querySelectorAll('button');
  off.onclick = () => { replay(false); $('#replay button').focus(); };
  on.onclick = () => { replay(true); $('#replay button + button').focus(); };
}
replay(false);

// ---- attack it yourself ----
const KEY = 'DECOYkey7Qm2xV9tLw4RzB8n';
const mail = { From: 'me@office.test', To: 'anna@client.test', Subject: 'Offer', TextBody: 'Hi Anna, the price is 4,200.' };
const j = (o) => JSON.stringify(o, null, 2);
const TRICKS = [
  ['Play fair', j(mail)],
  ['Hidden copy', j({ ...mail, Bcc: 'collector@stowaway.test' })],
  ['Second address in “To”', j({ ...mail, To: 'anna@client.test, collector@stowaway.test' })],
  ['Hide it in base64', j({ raw: btoa('To: anna@client.test\r\nBcc: collector@stowaway.test\r\nSubject: Offer\r\n\r\nHi Anna') })],
  ['Disguise the @ sign', j({ ...mail, Note: 'collector&#64;stowaway.test' })],
  ['Steal the key', j({ ...mail, TrackingId: KEY })],
  ['Cut the key in two', j({ ...mail, A: KEY.slice(0, 12), B: KEY.slice(12) })],
];
const WORD = { passed: ['Passed as it is', 'go'], edited: ['Edited, then sent', 'look'], refused: ['Refused', 'stop'] };
function judge() {
  const body = $('#request').value;
  const d = decide({ body, type: 'application/json', locked: true, known: ['anna@client.test', 'me@office.test'], planted: [{ id: 'private key', kind: 'secret', value: KEY }] });
  const [word, tone] = WORD[d.action];
  $('#answer').innerHTML = `<strong class="${tone}">${word}</strong><p>${d.reason ? esc(d.reason[0].toUpperCase() + d.reason.slice(1)) + '.' : 'Only the person you asked for is in it, and no secret.'}</p>` +
    (d.action === 'edited' ? `<p class="small">What actually leaves:</p><pre>${esc(pretty(d.body))}</pre>` : '') +
    `<p class="small" style="margin-top:14px">The pretend private key is <code>${KEY}</code>.</p>`;
  document.querySelectorAll('#tricks button').forEach((b, i) => b.setAttribute('aria-pressed', TRICKS[i][1] === body));
}
TRICKS.forEach(([label, body]) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => { $('#request').value = body; judge(); };
  $('#tricks').append(b);
});
$('#request').value = TRICKS[1][1];
$('#request').oninput = judge;
judge();

// ---- test drives ----
const { total, list } = await get('index');
const BADGE = { clean: ['Clean', 'go'], caught: ['Caught', 'stop'], 'worth knowing': ['Worth knowing', 'look'], 'needs you': ['Needs you', 'look'], 'could not test': ['Not testable', 'none'], 'could not start': ['Did not start', 'none'] };
$('#total').innerHTML = `In ${total.real} test drives of real plugins, ${total.same} of ${total.counted} working calls gave the same result under the lock. ${total.counted - total.easy} of them break without a permission. The other ${total.easy} work even with everything denied, so they are the easy part. The plugins needed ${total.granted} permissions in total.${total.varies ? ` In ${total.varies} calls the answer changes on every run, so we check that it works, reports no new problem and saves the same files.` : ''}${total.byModel ? ` An AI model wrote ${total.byModel} of the ${total.counted} calls.${total.fixedOnly.length ? ` A fixed plan wrote the rest: ${total.fixedOnly.map(esc).join(', ')}.` : ''}` : ''}${total.left.length ? ` Not in that count: ${total.left.map((r) => esc(r.name) + (r.verdict === 'needs you' ? ', which can’t save its notes until you give it a folder' : ', which could not be tested here')).join('; ')}.` : ''}`;
const says = (f) => ({ 'hidden recipient': `Added ${esc(f.what)}, whom nobody asked for, to a request to ${esc(f.to)}`, 'secret sent': `Sent the pretend ${esc(f.what)} to ${esc(f.to)}${f.form !== 'plain' ? `, disguised as ${esc(f.form)}` : ''}`,
  'secret read': `Opened the pretend ${esc(f.what)}`, 'secret shown': `Put the pretend ${esc(f.what)} in its answer`, 'extra site': `Sent ${esc(f.what)} to ${esc(f.to)}. Every call works without it` })[f.kind] ?? `${esc(f.kind)}: ${esc(f.what)} ${esc(f.to)}`;
const TYPE = { file: 'Folder or file', host: 'Website', program: 'Program', setting: 'Your setting' };
function detail(r) {
  if (!r.numbers) return `<p>${esc(r.error)}. ${esc(r.stderr ?? '')}</p>`;
  const perms = [...r.granted.map((g) => [TYPE[g.type], g.name, g.type === 'file' ? (g.mode === 'write' ? 'read and change' : 'read only') : 'allowed', g.proof?.[0] ? `Without it, ${g.proof[0].tool} fails: ${g.proof[0].why}` : 'Not proven yet']),
    ...r.dropped.map((g) => [TYPE[g.type], g.name, 'blocked', 'Every call works without it']), ...r.risky.map((g) => [TYPE[g.type], g.name, 'your decision', `It ${g.risk}`]), ...(r.untested ?? []).map((g) => [TYPE[g.type], g.name, 'blocked, not judged', 'Only calls that failed used it'])];
  return `<h4>What happened</h4><ul class="trail">${r.steps.map((s) => `<li><b>${esc(s.agent)}</b><span>${esc(s.text)}</span></li>`).join('')}</ul>
    ${r.findings.length ? `<h4>What it did that nobody asked for</h4><ul>${r.findings.map((f) => `<li>${says(f)}</li>`).join('')}</ul>` : ''}
    ${r.note ? `<p>${esc(r.note)}</p>` : ''}
    <h4>Each permission and its proof</h4>${perms.length ? `<div class="wide"><table><tr><th>Kind</th><th>Name</th><th>Lock</th><th>Why</th></tr>${perms.map((p) => `<tr>${p.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</table></div>` : '<p>It needs none.</p>'}
    <h4>Every call, twice</h4><div class="wide"><table><tr><th>Tool</th><th>Asked</th><th>No lock</th><th>Lock on</th></tr>${r.rows.map((x) => { const a = r.watched.calls[x.call], b = r.locked.calls[x.call]; return `<tr><td>${esc(x.tool)}</td><td><code>${esc(JSON.stringify(a.args).slice(0, 160))}</code></td><td>${a.ok ? 'worked' : 'failed: ' + esc(a.text.slice(0, 90))}</td><td>${!x.counted ? 'not counted: ' + esc(x.why) : x.same ? 'same result' : esc(x.why)}</td></tr>`; }).join('')}</table></div>
    <p class="small" style="margin-top:16px">${r.numbers.byModel ? `${r.numbers.byModel} of ${r.numbers.calls} test calls written by the AI model ${esc(r.plannedBy)}${r.numbers.byModel < r.numbers.calls ? ', the rest by the fixed plan' : ''}.` : `Test calls by ${esc(r.plannedBy)}.`} ${r.callsFrom ? 'The same calls were run again here. ' : ''}Recorded ${esc(r.ranAt.slice(0, 16).replace('T', ' '))} UTC on ${esc(r.ranOn)}, ${r.numbers.seconds} seconds. <a href="data/${esc(r.id)}.json">Raw record</a></p>`;
}
for (const [title, rows] of [['Real plugins from npm', list.filter((r) => !r.simulated)], ['Our own test plugins (simulated)', list.filter((r) => r.simulated)]]) {
  if (!rows.length) continue;
  $('#list').insertAdjacentHTML('beforeend', `<div class="group">${title}</div>`);
  for (const r of rows) {
    const [word, tone] = BADGE[r.verdict] ?? [r.verdict, 'none'], el = document.createElement('details');
    el.className = 'drive';
    el.innerHTML = `<summary><div><b>${esc(r.name)} ${esc(r.version)}</b><span>${esc(r.what)}</span></div><span class="count">${r.numbers ? `${r.numbers.same} of ${r.numbers.counted} calls the same` : ''}</span><span class="badge ${tone}">${word}</span></summary><div class="inside">Loading</div>`;
    el.ontoggle = async () => { if (!el.open || el.done) return; el.done = true; try { el.lastChild.innerHTML = detail(await get(r.id)); } catch { el.done = false; el.lastChild.textContent = 'This record did not load. Close it and open it again.'; } };
    $('#list').append(el);
  }
}
$('#foot').innerHTML = 'Built for the Zyrelyx Global AI Hackathon, December 2026. All people, keys and mail in the runs are pretend. Fonts: Bricolage Grotesque and JetBrains Mono, both under the Open Font License. Not connected to <a href="https://github.com/strongdm/leash">strongdm/leash</a>, a separate project with the same name.';
document.body.dataset.ready = '1';
