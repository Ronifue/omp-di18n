import { expect, test } from 'bun:test';
import { translateNativePrefs, translateViewProps } from '../omp-di18n/localization/view.ts';

test('view translation keeps content data opaque and translates configured chrome fields', () => {
  const translate = text => ({ Title: '标题', Label: '标签', Detail: '详情' }[text] ?? text);
  const content = { role: 'omp.assistant', text: 'Title' };
  expect(translateViewProps('text', content, true, false, translate)).toBe(content);

  const chrome = { role: 'omp.picker', title: 'Title', options: [{ label: 'Label', id: 'opaque' }] };
  const localized = translateViewProps('picker', chrome, true, false, translate);
  expect(localized.title).toBe('标题');
  expect(localized.options).toBe(chrome.options);
});

test('view translation preserves linked spans and native control values', () => {
  const tip = [{ t: 'Read ' }, { t: 'docs', href: 'https://example.test', target: '_blank' }];
  const linked = translateViewProps('card', { role: 'omp.welcome', term: { tip } }, true, false, text => text === 'Read docs' ? '阅读 docs' : text);
  expect(linked.term.tip.at(-1)).toMatchObject({ t: 'docs', href: 'https://example.test', target: '_blank' });

  const prefs = { k: 'prefs', p: { title: 'Settings', sections: [{ id: 'general', rows: [{ id: 'mode', label: 'Mode', control: { k: 'choice', value: 'off', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] } }] }], term: { values: { mode: 'off' } } } };
  const result = translateNativePrefs(prefs, value => ({ Settings: '设置', Mode: '模式', Off: '关闭', On: '开启' }[value] ?? value));
  expect(result.p.sections[0].rows[0].control.value).toBe('off');
  expect(result.p.sections[0].rows[0].control.options[0].label).toBe('关闭');
  expect(result.p.term.values.mode).toBe('关闭');
});
