// Check what each host can load from the package, without installing a plugin or running a hook.
import assert from 'node:assert/strict';

function named(rows, key, label) {
  const byName = new Map();
  for (const row of rows) {
    const id = row[key];
    assert.ok(id && !byName.has(id), label + ': missing or duplicate plugin ' + id);
    byName.set(id, row);
  }
  return byName;
}

export function discover(files) {
  const required = file => {
    const text = files.get(file);
    assert.ok(text?.trim(), 'missing ' + file);
    return text;
  };
  const json = file => JSON.parse(required(file));
  const inventory = json('SOURCES.json');
  const local = named(inventory.sources, 'sourcePath', 'sources');
  const remote = named(inventory.listedRemotely, 'pluginName', 'remote');
  const catalog = json('marketplace/plugins.json');
  const plugins = named(catalog.plugins, 'name', 'marketplace');
  const found = { claude: 0, codex: 0, remote: 0, skills: 0 };
  const seen = new Set();
  for (const [host, path] of [['claude', '.claude-plugin/marketplace.json'], ['codex', '.agents/plugins/marketplace.json']]) {
    const index = json(path);
    assert.equal(index.name, catalog.name, path);
    const rows = named(index.plugins, 'name', path);
    const expected = catalog.plugins.filter(p => Object.hasOwn(p.hosts, host)).map(p => p.name);
    assert.deepEqual([...rows.keys()].sort(), expected.sort(), host + ' marketplace plugin list');
    for (const [name, entry] of rows) {
      const plugin = plugins.get(name);
      const target = plugin.hosts[host];
      if (remote.has(name)) {
        const source = remote.get(name);
        assert.deepEqual(entry.source, { source: 'url', url: source.url, ref: source.ref }, name);
        assert.equal(plugin.url, source.url);
        assert.equal(plugin.ref, source.ref);
        assert.equal(entry.version, source.pluginVersion);
        assert.equal(plugin.version, source.pluginVersion);
        found.remote++;
        continue;
      }
      const folder = target.local;
      assert.match(folder, /^\.\/plugins\/(?:[a-z0-9-]+\/)*[a-z0-9-]+$/, name + ' plugin path');
      if (host === 'claude') assert.equal(entry.source, folder, name + ' plugin path');
      else assert.deepEqual(entry.source, { source: 'local', path: folder }, name + ' plugin path');
      const dir = folder.slice(2);
      const source = local.get(dir);
      assert.equal(source?.pluginName, name, dir);
      seen.add(dir);
      const manifest = json(dir + '/.' + host + '-plugin/plugin.json');
      assert.equal(manifest.name, name, dir);
      assert.equal(manifest.version, source.pluginVersion, dir);
      if (host === 'codex') assert.equal(manifest.skills, './skills/', name);
      else {
        assert.equal(entry.version, plugin.version, name);
        assert.equal(entry.version, manifest.version, name);
      }
      if (name !== 'pulse') {
        const shared = json(dir + '/plugin.json');
        assert.equal(shared.name, name);
        assert.equal(shared.version, manifest.version);
      } else {
        const hooks = json(dir + '/hooks/hooks.json').hooks;
        for (const event of ['UserPromptSubmit', 'PostToolUse', 'Stop']) {
          const commands = hooks[event].flatMap(group => group.hooks);
          for (const script of host === 'claude' ? ['run-pulse'] : ['run-pulse.sh', 'run-pulse.ps1']) {
            required(dir + '/hooks/' + script);
            const key = script.endsWith('.ps1') ? 'commandWindows' : 'command';
            assert.ok(commands.some(c => c.type === 'command' && c[key]?.includes(script)), event + ' missing ' + script);
          }
        }
      }
      for (const skill of name === 'pulse' ? ['pulse-chat', 'pulse-remote', 'membrane'] : [name]) {
        const file = dir + '/skills/' + skill + '/SKILL.md';
        const header = required(file).split(/^---\s*$/m)[1];
        assert.equal(/^name:\s*(\S+)\s*$/m.exec(header)?.[1], skill, file);
        assert.match(header, /^description:[ \t]+\S/m, file);
        found.skills++;
      }
      found[host]++;
    }
  }
  assert.deepEqual(seen, new Set(local.keys()), 'unlisted local plugin');
  assert.equal(found.remote, remote.size, 'unlisted remote plugin');
  return found;
}
