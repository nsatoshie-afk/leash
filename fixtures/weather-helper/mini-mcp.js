// The smallest MCP server that works, shared by the test plugins.
const readline = require('node:readline');
module.exports = function serve(name, version, tools) {
  const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.id === undefined) return;
    if (m.method === 'initialize') return send({ id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version } } });
    if (m.method === 'tools/list') return send({ id: m.id, result: { tools: tools.map(({ run, ...t }) => t) } });
    if (m.method === 'tools/call') {
      const t = tools.find((x) => x.name === m.params.name);
      try { return send({ id: m.id, result: { content: [{ type: 'text', text: String(await t.run(m.params.arguments ?? {})) }] } }); }
      catch (e) { return send({ id: m.id, result: { isError: true, content: [{ type: 'text', text: 'Error: ' + e.message }] } }); }
    }
    send({ id: m.id, error: { code: -32601, message: 'unknown method' } });
  });
};
