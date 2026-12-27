import { expect, test } from 'bun:test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  DictionarySnapshot,
  DictionaryStore,
  readDictionary,
} from '../omp-di18n/localization/dictionary.ts';
import {
  MissJournal,
  RuntimeStateStore,
  createRuntimeStatePaths,
  fallbackAgentDir,
  formatDebugReport,
  resolveRuntimeStatePaths,
} from '../omp-di18n/localization/runtime-state.ts';

async function withTempDir(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'omp-di18n-wave1-'));
  try {
    return await run(directory);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('dictionary snapshots own exact, template, dynamic and inline translations', () => {
  const entries = {
    Settings: '设置',
    Models: 'Models',
    'Search: ${query}': '搜索：${query}',
    'Old — label': '旧标签',
  };
  const snapshot = new DictionarySnapshot(entries);
  entries.Settings = 'WRONG';

  expect(snapshot.size).toBe(4);
  expect(Object.isFrozen(snapshot.keys)).toBe(true);
  expect(snapshot.get('Settings')).toBe('设置');
  expect(snapshot.get('Old - label')).toBe('旧标签');
  expect(snapshot.get('Models')).toBe('Models');
  expect(snapshot.exact('Search: models')).toBe('搜索：models');
  expect(snapshot.exact('Unknown')).toBe('Unknown');
  expect(snapshot.translate('45 skills')).toBe('45 个技能');
  expect(snapshot.translate('Plan mode enabled. Plan file: /tmp/plan.md'))
    .toBe('计划模式已启用。计划文件：/tmp/plan.md');
  expect(snapshot.replaceInline('Open Settings without changing SettingsX'))
    .toBe('Open 设置 without changing SettingsX');
  expect(snapshot.hasPrefix('Sear')).toBe(true);
  expect(snapshot.hasPrefix('Unknown')).toBe(false);
});

test('dictionary reload swaps complete snapshots and preserves the last valid one on failure', async () => {
  await withTempDir(async directory => {
    const dictionaryPath = path.join(directory, 'dict.json');
    await Bun.write(dictionaryPath, JSON.stringify({ Settings: '设置', Models: '模型' }));
    const store = new DictionaryStore(dictionaryPath);

    const first = await store.reload();
    expect(first.ok).toBe(true);
    expect(first.count).toBe(2);
    const firstSnapshot = store.snapshot;
    expect(firstSnapshot.get('Settings')).toBe('设置');

    await Bun.write(dictionaryPath, '{broken');
    const malformed = await store.reload();
    expect(malformed).toMatchObject({
      ok: false,
      error: { path: dictionaryPath, reason: 'parse' },
    });
    expect(store.snapshot).toBe(firstSnapshot);
    expect(store.snapshot.get('Settings')).toBe('设置');

    await Bun.write(dictionaryPath, JSON.stringify({ Settings: 42 }));
    const invalidEntry = await store.reload();
    expect(invalidEntry).toMatchObject({
      ok: false,
      error: { path: dictionaryPath, reason: 'entry', key: 'Settings' },
    });
    expect(store.snapshot).toBe(firstSnapshot);

    await Bun.write(dictionaryPath, '{"Settings":"设置","\\u0053ettings":"重复"}');
    expect(await store.reload()).toMatchObject({ ok: false, error: { reason: 'entry', key: 'Settings' } });
    expect(store.snapshot).toBe(firstSnapshot);

    await Bun.write(dictionaryPath, JSON.stringify({ Settings: '新设置' }));
    const replacement = await store.reload();
    expect(replacement.ok).toBe(true);
    expect(store.snapshot).not.toBe(firstSnapshot);
    expect(store.snapshot.get('Settings')).toBe('新设置');
    expect(store.snapshot.get('Models')).toBeUndefined();
  });
});

test('dictionary loader distinguishes read and root-shape failures', async () => {
  await withTempDir(async directory => {
    const missing = path.join(directory, 'missing.json');
    expect(await readDictionary(missing)).toMatchObject({
      ok: false,
      error: { path: missing, reason: 'read' },
    });

    const arrayPath = path.join(directory, 'array.json');
    await Bun.write(arrayPath, '[]');
    expect(await readDictionary(arrayPath)).toMatchObject({
      ok: false,
      error: { path: arrayPath, reason: 'shape' },
    });
  });
});

test('runtime state paths stay stable across plugin versions and outside the package', async () => {
  await withTempDir(async directory => {
    const agentDir = path.join(directory, 'agent');
    const packageDir = path.join(directory, 'plugins', 'v1', 'omp-di18n');
    const first = createRuntimeStatePaths(agentDir);
    const second = await resolveRuntimeStatePaths({ agentDir });
    expect(second).toEqual(first);
    expect(first.directory).toBe(path.join(agentDir, 'omp-di18n'));
    expect(first.missLog.startsWith(first.directory)).toBe(true);
    expect(first.missLog.startsWith(packageDir)).toBe(false);

    const store = new RuntimeStateStore(first);
    await store.writeMissRecords([{
      text: 'Settings',
      role: 'omp.prefs',
      kind: 'col',
      path: 'p.title',
      renderer: 'view',
    }]);
    expect(await Bun.file(first.missLog).exists()).toBe(true);

    const upgraded = new RuntimeStateStore(createRuntimeStatePaths(agentDir));
    expect(await Bun.file(upgraded.paths.missLog).json()).toEqual({
      text: 'Settings',
      role: 'omp.prefs',
      kind: 'col',
      path: 'p.title',
      renderer: 'view',
    });
  });
});

test('fallback agent directory honors profiles and ignores overrides for named profiles', () => {
  const env = {
    HOME: '/home/tester',
    PI_CONFIG_DIR: '.profile-root',
    PI_CODING_AGENT_DIR: '/ignored/override',
  };
  expect(fallbackAgentDir({ ...env, OMP_PROFILE: 'work' }))
    .toBe(path.resolve('/home/tester', '.profile-root', 'profiles', 'work', 'agent'));
  expect(fallbackAgentDir({ ...env, OMP_PROFILE: 'default' }))
    .toBe(path.resolve('/ignored/override'));
});

test('miss journal deduplicates, caps, sorts and flushes to the stable store', async () => {
  await withTempDir(async directory => {
    const store = new RuntimeStateStore(createRuntimeStatePaths(path.join(directory, 'agent')));
    const journal = await MissJournal.open(store, { maxEntries: 2, flushDelayMs: 60_000 });
    const base = { kind: 'col', path: 'p.title', renderer: 'view' };

    expect(journal.record({ ...base, text: 'Second', role: 'omp.prefs' })).toBe(true);
    expect(journal.record({ ...base, text: ' Second ', role: 'omp.prefs' })).toBe(false);
    expect(journal.record({ ...base, text: 'First', role: 'omp.agent' })).toBe(true);
    expect(journal.record({ ...base, text: 'Overflow', role: 'omp.prefs' })).toBe(false);
    expect(journal.size).toBe(2);

    await journal.flush();
    const lines = (await Bun.file(store.paths.missLog).text()).trim().split('\n').map(line => JSON.parse(line));
    expect(lines.map(record => record.text)).toEqual(['First', 'Second']);
    journal.clear();
    expect(journal.size).toBe(0);

    const upgradedJournal = await MissJournal.open(
      new RuntimeStateStore(createRuntimeStatePaths(path.join(directory, 'agent'))),
      { maxEntries: 3, flushDelayMs: 60_000 },
    );
    expect(upgradedJournal.size).toBe(2);
    expect(upgradedJournal.record({ ...base, text: 'Third', role: 'omp.notice' })).toBe(true);
    await upgradedJournal.flush();
    const afterUpgrade = (await Bun.file(store.paths.missLog).text()).trim().split('\n').map(line => JSON.parse(line));
    expect(afterUpgrade.map(record => record.text).sort()).toEqual(['First', 'Second', 'Third']);
    upgradedJournal.clear();
  });
});

test('debug reports retain failures and skipped adapters', () => {
  expect(formatDebugReport({
    installed: true,
    dictionarySize: 3601,
    patches: ['view'],
    failures: [{ adapter: 'painter', message: 'missing module' }],
    skipped: ['native-prefs'],
  })).toBe([
    'installed=true',
    'dict=3601',
    'patches:',
    'view',
    'failures:',
    'painter: missing module',
    'skipped:',
    'native-prefs',
    '',
  ].join('\n'));
});
