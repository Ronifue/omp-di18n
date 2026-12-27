import { expect, test } from 'bun:test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { DictionarySnapshot } from '../omp-di18n/localization/dictionary.ts';
import { DictionaryStore } from '../omp-di18n/localization/dictionary.ts';
import { translatePainterBlock } from '../omp-di18n/localization/painter.ts';

const node = term => ({ props: () => ({ term }) });
const dictionary = new DictionarySnapshot({
  Models: '模型',
  Roles: '角色',
  'Deny and send message': '拒绝并发送消息',
  'No matching settings': '没有匹配的设置',
});

test('painter labels come from the active dictionary and preserve row width', () => {
  const block = { rows: ['│ Models │', '│ item model │'] };
  const result = translatePainterBlock(dictionary, 'omp.model-hub', 'picker', block, node(undefined));
  expect(result.rows[0]).toBe('│ 模型   │');
  expect(result.rows[1]).toBe(block.rows[1]);
  expect(result).not.toBe(block);
});

test('interactive painter rows and content roles stay unchanged', () => {
  const block = { rows: ['Deny and send message', 'Deny and send message', 'footer'], hits: [{ row: 0, item: 'choice' }] };
  const rows = translatePainterBlock(dictionary, 'omp.approval', 'row', block, node(undefined)).rows;
  expect(rows[0]).toBe('Deny and send message');
  expect(rows[1].trim()).toBe('拒绝并发送消息');
  expect(rows[2]).toBe('footer');
  expect(translatePainterBlock(dictionary, 'omp.assistant', 'row', block, node(undefined))).toBe(block);
});

test('disabled painter translation and absent dictionary entries are safe', () => {
  const block = { rows: ['│ Unknown label │'] };
  expect(translatePainterBlock(dictionary, 'omp.model-hub', 'picker', block, node(undefined), { enabled: false }))
    .toBe(block);
  expect(translatePainterBlock(dictionary, 'omp.model-hub', 'picker', block, node(undefined))).toBe(block);
});

test('settings search translates only the trailing styled match count, not the query or data rows', () => {
  const counts = new DictionarySnapshot({ '${count} matches': '${count} 项', 'to save': '保存' });
  const query = '2 matches';
  const banner = '│ ' + query + '   \x1b[38;5;246m2 matches\x1b[39m  \x1b[38;5;236m│\x1b[0m';
  const rows = [banner, '2 matches', 'to save · cancel', 'footer', 'bottom'];
  const block = { rows, hits: [{ row: 1, item: 'content' }, { row: 2, item: 'row:user' }] };
  const result = translatePainterBlock(counts, 'omp.prefs', 'prefs', block, { props: () => ({ query, editing: {} }) });
  expect(result.rows[0]).toContain('│ 2 matches   \x1b[38;5;246m2 项');
  expect(Bun.stringWidth(result.rows[0])).toBe(Bun.stringWidth(banner));
  expect(result.rows.slice(1)).toEqual(rows.slice(1));
});

test('setup uses the current key glyph in the splash hint and leaves provider rows intact', () => {
  const labels = new DictionarySnapshot({ 'press ${key} to skip': '按 ${key} 跳过', 'Type to search': '输入以搜索' });
  const splash = { rows: ['logo', '  \x1b[2mpress ⏎ to skip\x1b[0m  '] };
  const result = translatePainterBlock(labels, 'omp.setup.splash', 'col', splash, node({}));
  expect(Bun.stripANSI(result.rows[1]).trim()).toBe('按 ⏎ 跳过');
  expect(Bun.stringWidth(result.rows[1])).toBe(Bun.stringWidth(splash.rows[1]));
  const transition = translatePainterBlock(labels, 'omp.setup.scene', 'col', splash, node({ dissolve: {} }));
  expect(transition.rows[1]).toBe(result.rows[1]);
  const sheet = { rows: ['│ Type to search │', '│ Type to search │'], hits: [{ row: 0, item: 'custom' }] };
  const { rows } = translatePainterBlock(labels, 'omp.setup.sheet', 'picker', sheet, node({}));
  expect(rows[0]).toBe(sheet.rows[0]);
  expect(rows[1]).toContain('输入以搜索');
});

test('OAuth rows translate only the status next to its intact source, not the provider name', () => {
  const labels = new DictionarySnapshot({ 'logged in': '已登录' });
  const term = { look: 'omp.oauth', statuses: { provider: 'valid' }, sources: { provider: 'login' } };
  const row = '│ logged in \x1b[32m● logged in\x1b[0m (login) │';
  const render = text => translatePainterBlock(labels, 'omp.setup.sheet', 'picker', {
    rows: [text], hits: [{ row: 0, item: 'provider' }],
  }, node(term)).rows[0];
  const translated = render(row);
  expect(translated).toContain('│ logged in \x1b[32m● 已登录\x1b[0m (login)');
  expect(Bun.stringWidth(translated)).toBe(Bun.stringWidth(row));
  const clipped = row.replace('(login)', '(log…');
  expect(render(clipped)).toBe(clipped);
});

test('painter output follows the latest valid dictionary snapshot after reload', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'omp-di18n-painter-'));
  try {
    const dictionaryPath = path.join(directory, 'dict.json');
    await Bun.write(dictionaryPath, JSON.stringify({ Models: '模型' }));
    const store = new DictionaryStore(dictionaryPath);
    expect((await store.reload()).ok).toBe(true);
    const block = { rows: ['Models'] };
    const render = () => translatePainterBlock(store.snapshot, 'omp.model-hub', 'picker', block, node(undefined));
    expect(render().rows[0].trim()).toBe('模型');

    await Bun.write(dictionaryPath, JSON.stringify({ Models: '模型列表' }));
    expect((await store.reload()).ok).toBe(true);
    expect(render().rows[0].trim()).toBe('模型列表');
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
