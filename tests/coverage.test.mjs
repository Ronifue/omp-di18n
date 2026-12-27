import { expect, test } from 'bun:test';
import { DictionarySnapshot } from '../omp-di18n/localization/dictionary.ts';
import { changes, inspect, readInputs } from '../scripts/audit.mjs';

test('an upstream move into a display field reports both sources even when the wording stays the same', () => {
  const before = { rows: [['Search', 'menu:hint', 'picker:title']] };
  const after = { rows: [['Search', 'menu:label', 'picker:title']] };
  const [change] = changes(before, after);
  expect(change).toContain('- menu:hint');
  expect(change).toContain('+ menu:label');
  expect(change).not.toContain('picker:title');
});

test('the recorded OMP inventory has a translation or a reviewed exemption for every row', async () => {
  const { rows } = await Bun.file(new URL('../coverage/omp.json', import.meta.url)).json();
  const { snapshot, keep } = await readInputs();
  expect(inspect(rows, snapshot, keep).failures).toEqual([]);
});

test('missing or unchanged labels identify their upstream sources, even with a generic template', () => {
  const rows = [['Screen mode', 'prefs.display.screen.label'], ['Welcome', 'ui/welcome.ts:title'],
    ['Thinking: high', 'commands.effort.state.high']];
  const snapshot = new DictionarySnapshot({ Welcome: 'Welcome', 'Thinking: ${level}': '思考：${level}' });
  const { failures } = inspect(rows, snapshot, {});
  expect(failures).toHaveLength(rows.length);
  for (const [text, source] of rows) expect(failures.some(line => line.includes(text) && line.includes(source))).toBe(true);
});

test('a token counter cannot turn English settings prose into a passing translation', async () => {
  const { snapshot } = await readInputs();
  const changed = 'Ask for several predictions instead of one, using a few more output tokens';
  const source = 'prefs.interaction.composer.predictionAlternatives.description.nerd.win32';
  const { failures } = inspect([[changed, source]], snapshot, {});
  expect(failures.some(line => line.includes(changed) && line.includes(source))).toBe(true);
  expect(snapshot.translate('1.5K of 128,000 tokens')).toBe('1.5K / 128,000 个词元');
});

test('broken placeholders, empty reasons and stale exemptions cannot silently pass the audit', () => {
  const rows = [['Turn ${value}', 'ui/turn:title'], ['API', 'ui/summary:unit']];
  const snapshot = new DictionarySnapshot({ 'Turn ${number}': '第 ${other} 轮' });
  const { failures } = inspect(rows, snapshot, { API: ' ', Removed: 'Brand name' });
  expect(failures.some(line => line.includes('占位符') && line.includes('Turn'))).toBe(true);
  expect(failures.some(line => line.includes('理由') && line.includes('API'))).toBe(true);
  expect(failures.some(line => line.includes('过期') && line.includes('Removed'))).toBe(true);
});

test('a more specific message wins over a generic suffix without leaking a scoped template', () => {
  const snapshot = new DictionarySnapshot({
    '${amount} used': '已用 ${amount}',
    'Compact: context ${percent}% used': '压缩：上下文已用 ${percent}%',
    '@omp.prefs.editor Limit ${amount}': '上限 ${amount}',
    '@omp.transcript Turn ${number}': '第 ${number} 轮',
  });
  expect(snapshot.translate('Compact: context 25% used')).toBe('压缩：上下文已用 25%');
  expect(snapshot.translate('Limit 3', 'omp.prefs.editor.sheet')).toBe('上限 3');
  expect(snapshot.translate('Limit 3', 'omp.prefs.editorial')).toBe('Limit 3');
  expect(snapshot.translate('Limit 3')).toBe('Limit 3');
  const result = inspect([['Turn ${value}', 'ui/transcript:title']], snapshot, {});
  expect(result.counts.restrictedTemplates).toBe(1);
});
