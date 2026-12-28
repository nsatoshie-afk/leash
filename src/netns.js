// Runs inside a fresh network namespace that has no way out.
// Every IPv4 address there leads back to this machine ("AnyIP"), so whatever
// address the plugin dials, it reaches the listeners below. They are handed to
// the parent process, which is the only one with a real network connection.
import { execFileSync, spawn } from 'node:child_process';
import dgram from 'node:dgram';
import net from 'node:net';

const ip = (...a) => execFileSync('ip', a, { stdio: ['ignore', 'ignore', 'inherit'] });
const listen = (port) => new Promise((ok, no) => {
  const s = net.createServer();
  s.once('error', no);
  s.listen({ port, host: '0.0.0.0', backlog: 64 }, () => ok(s));
});

process.once('message', async ({ ports }) => {
  try {
    ip('link', 'set', 'lo', 'up');
    ip('route', 'add', 'local', '0.0.0.0/0', 'dev', 'lo');
    const udp = dgram.createSocket('udp4');
    await new Promise((ok, no) => { udp.once('error', no); udp.bind(53, '0.0.0.0', ok); });
    await new Promise((ok) => process.send({ dns: true }, udp, ok));
    udp.close(); // the parent has its own copy; two readers would split the traffic
    for (const port of ports) {
      const s = await listen(port);
      await new Promise((ok) => process.send({ tcp: port }, s, ok));
      s.close();
    }
    process.once('message', ({ command, env }) => {
      const child = spawn(command[0], command.slice(1), { stdio: ['inherit', 'inherit', 'inherit'], env });
      child.on('exit', (code, signal) => { process.send({ exit: code, signal }, () => process.exit(0)); });
      child.on('error', (e) => { process.send({ failed: e.message }, () => process.exit(1)); });
    });
    process.send({ ready: true });
  } catch (e) {
    process.send({ failed: e.message }, () => process.exit(1));
  }
});
process.on('disconnect', () => process.exit(0));
