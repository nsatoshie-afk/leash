import assert from 'node:assert/strict';
import test from 'node:test';
import { missing } from '../src/need.js';
import { repair } from '../src/planner.js';
import { makeWorld } from '../src/world.js';

const tools = [{ name: 'tag_note', inputSchema: { type: 'object', required: ['paths'], properties: { paths: { type: 'array', items: { type: 'string' } }, tags: { type: 'array', items: { type: 'string' } }, dry_run: { type: 'boolean' } } } }];
const call = (error) => repair({ tools, world: makeWorld(), model: null, failed: [{ index: 0, tool: 'tag_note', args: { paths: ['/work/a.md'] }, error }] });

test('without a model, a refusal still teaches the planner', async () => {
  assert.deepEqual((await call('Path must be vault-relative')).get(0).args.paths, ['a.md']);
  const args = (await call('tags: At least one tag is required')).get(0).args;
  assert.equal(args.tags.length, 1);
  assert.ok(!('dry_run' in args));
});
test('a refusal with nothing to learn changes nothing', async () => assert.equal((await call('boom')).size, 0));
test('missing tools are named by package', () => assert.deepEqual(missing('/nowhere'), ['bubblewrap', 'strace', 'iproute2', 'openssl', 'util-linux']));
