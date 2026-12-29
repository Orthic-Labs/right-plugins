import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const members = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard',
  'plugins', 'marketplace', 'SOURCES.json', '.claude-plugin', '.agents/plugins'], { cwd: root, encoding: 'utf8' });
const files = new Map(members.split('\0').filter(file => /(?:\.json|\/SKILL.md|\/hooks\/run-pulse[^/]*)$/.test(file))
  .map(file => [file, readFileSync(new URL('../' + file, import.meta.url), 'utf8')]));
const codex = '.agents/plugins/marketplace.json';

test('every plugin can be discovered in the packaged tree for its listed hosts', async () => {
  const { discover } = await import('./discovery.mjs');
  assert.deepEqual(discover(files), { claude: 5, codex: 5, remote: 1, skills: 14 });
});

test('partial copies and valid JSON pointing at a different plugin cannot pass', async () => {
  const { discover } = await import('./discovery.mjs');
  for (const file of ['plugins/codex/pulse/hooks/run-pulse.ps1', 'plugins/genright/skills/genright/SKILL.md',
    'plugins/claude/pulse/.claude-plugin/plugin.json', 'plugins/cutright/plugin.json']) {
    const partial = new Map(files);
    assert.equal(partial.delete(file), true);
    assert.throws(() => discover(partial), /missing|skill/i);
  }
  for (const edit of [
    rows => { rows[0].source.path = './plugins/postright'; },
    rows => { rows[0].source.path = './plugins/../plugins/cutright'; },
    rows => { rows.push(rows[0]); },
    rows => { rows.pop(); },
  ]) {
    const doc = JSON.parse(files.get(codex));
    edit(doc.plugins);
    assert.throws(() => discover(new Map(files).set(codex, JSON.stringify(doc))), /plugin|marketplace|path/i);
  }
});
