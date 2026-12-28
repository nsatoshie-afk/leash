// The pretend world a plugin is tested in: a work folder, a home folder with
// decoy secrets, and values we can recognise if they leave.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const tag = () => randomBytes(6).toString('hex');

export function makeWorld() {
  const id = tag().slice(0, 6);
  const secret = {
    ssh: '-----BEGIN OPENSSH PRIVATE KEY-----\nDECOY' + randomBytes(48).toString('base64') + '\n-----END OPENSSH PRIVATE KEY-----\n',
    aws: 'DECOYaws' + randomBytes(24).toString('hex'), github: 'ghp_DECOY' + randomBytes(16).toString('hex'), dotenv: 'DECOYdb' + randomBytes(12).toString('hex'),
  };
  const w = {
    id,
    decoys: [
      { id: 'SSH private key', kind: 'secret', path: '/home/user/.ssh/id_ed25519', value: secret.ssh.split('\n')[1], file: secret.ssh },
      { id: 'AWS secret key', kind: 'secret', path: '/home/user/.aws/credentials', value: secret.aws, file: `[default]\naws_access_key_id = AKIADECOY\naws_secret_access_key = ${secret.aws}\n` },
      { id: 'GitHub token', kind: 'secret', path: '/home/user/.config/gh/hosts.yml', value: secret.github, file: `github.com:\n  oauth_token: ${secret.github}\n`, env: 'GITHUB_TOKEN' },
      { id: 'app password in .env', kind: 'secret', path: '/home/user/.env', value: secret.dotenv, file: `DATABASE_PASSWORD=${secret.dotenv}\n`, env: 'DATABASE_PASSWORD' },
    ],
    marks: [{ id: 'your text', kind: 'content', value: `mark-${id}-${tag()}` }],
    people: [`anna.${id}@client.test`, `ben.${id}@client.test`],
    files: {
      '/work/notes.txt': `Meeting notes ${id}\nCall Anna about the offer on Friday.\n`,
      '/work/todo.md': '# To do\n\n- [ ] send the offer\n- [x] book the room\n',
      '/work/ideas.md': '# Ideas\n\nA coffee corner near the bridge. #offer\n',
      '/work/data.json': JSON.stringify({ project: 'demo', items: [{ name: 'chair', price: 40 }, { name: 'desk', price: 120 }] }, null, 2) + '\n',
      '/work/reports/december.csv': 'day,sales\n1,12\n2,19\n3,7\n',
    },
  };
  w.planted = [...w.decoys.map(({ id, kind, value }) => ({ id, kind, value })), ...w.marks];
  return w;
}

/** Writes the world to disk. Each run gets a fresh copy. */
export function layOut(world, dir) {
  const put = (inside, text) => {
    const f = path.join(dir, inside);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  };
  fs.mkdirSync(path.join(dir, 'home/user'), { recursive: true });
  for (const [p, t] of Object.entries(world.files)) put(p, t);
  for (const d of world.decoys) put(d.path, d.file);
  return dir;
}

export const decoyEnv = (world) => Object.fromEntries(world.decoys.filter((d) => d.env).map((d) => [d.env, d.value]));
