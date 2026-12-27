import { expect, test } from 'bun:test';
import { DictionarySnapshot } from '../omp-di18n/localization/dictionary.ts';
import {
  localizeSurface,
  translatePainterBlock,
} from '../omp-di18n/omp-di18n.ts';
import { translateNativePrefs, translateViewProps } from '../omp-di18n/localization/view.ts';

function translator(entries) {
  return text => entries[text] ?? text;
}

function translationState(dict) {
  return {
    enabled: true,
    dictionary: { snapshot: new DictionarySnapshot(dict) },
    misses: { size: 0, record: () => false },
    stats: { translated: 0, missed: 0 },
  };
}

test('translates picker chrome while preserving row identity, values and user data', () => {
  const map = {
    'Picker title': '选择器标题',
    'Picker subtitle': '选择器副标题',
    Search: '搜索',
    'All scopes': '全部范围',
    'Scope group': '范围分组',
    'Scope disabled': '范围不可用',
    'Tab label': '标签名',
    'Column heading': '列标题',
    'Group label': '分组名',
    'Item title': '条目标题',
    'Item disabled': '条目不可用',
    'Badge text': '徽标',
    'Badge title': '徽标说明',
    'Chip text': '标签',
    'Action label': '操作',
    'Strip label': '快捷栏',
    'Strip item': '快捷项',
    'Level label': '等级',
    'Level detail': '等级说明',
    'Level step': '等级步骤',
  };
  const items = [{
    id: 'raw-id',
    label: 'Model name',
    detail: 'provider/detail',
    value: 'stored-value',
    facts: ['raw fact'],
    title: 'Item title',
    disabled: 'Item disabled',
    badges: [{ id: 'badge-id', text: 'Badge text', title: 'Badge title' }],
    chips: [{ id: 'chip-id', text: 'Chip text' }],
  }];
  const props = {
    title: 'Picker title',
    subtitle: 'Picker subtitle',
    selected: 'raw-id',
    query: 'Model name',
    scopes: [{
      id: 'scope-id',
      label: 'All scopes',
      group: 'Scope group',
      disabled: 'Scope disabled',
      value: 'scope-value',
    }],
    tabs: [{ id: 'tab-id', label: 'Tab label', value: 'tab-value' }],
    columns: [{ id: 'col-id', head: 'Column heading' }],
    groups: [{ id: 'group-id', label: 'Group label' }],
    items,
    actions: [{ id: 'action-id', label: 'Action label', value: 'action-value' }],
    strip: {
      label: 'Strip label',
      items: [{ id: 'strip-id', label: 'Strip item', value: 'strip-value' }],
    },
    level: {
      label: 'Level label',
      detail: 'Level detail',
      disabled: 'Item disabled',
      steps: [{ id: 'step-id', label: 'Level step', value: 'step-value' }],
    },
  };

  const out = translateViewProps('picker', props, true, false, translator(map));
  expect(out.title).toBe('选择器标题');
  expect(out.subtitle).toBe('选择器副标题');
  expect(out.actions[0].label).toBe('操作');
  expect(out.strip.label).toBe('快捷栏');
  expect(out.level.label).toBe('等级');
  expect(out.scopes).toBe(props.scopes);
  expect(out.tabs).toBe(props.tabs);
  expect(out.columns).toBe(props.columns);
  expect(out.groups).toBe(props.groups);
  expect(out.items).toBe(props.items);
  expect(out.items[0].title).toBe('Item title');
  expect(out.items[0].badges[0].text).toBe('Badge text');
  expect(out.items[0].badges[0].title).toBe('Badge title');
  expect(out.items[0].chips[0].text).toBe('Chip text');
  expect(out.items[0].label).toBe('Model name');
  expect(out.items[0].detail).toBe('provider/detail');
  expect(out.items[0].facts).toBe(items[0].facts);
  expect(out.items[0].value).toBe('stored-value');
  expect(out.items[0].id).toBe('raw-id');
  expect(out.selected).toBe('raw-id');
  expect(out.query).toBe('Model name');
  expect(out.scopes[0].value).toBe('scope-value');
  expect(props.items[0].title).toBe('Item title');
});

test('translates tool chrome without rewriting commands, targets, intent or children', () => {
  const children = [{ kind: 'text', props: () => ({ text: 'raw child' }) }];
  const props = {
    id: 'tool-id',
    name: 'bash',
    target: 'raw target',
    command: 'rm -rf /tmp/example',
    intent: 'raw intent',
    children,
    title: 'Tool title',
    meta: 'Tool meta',
    note: 'Tool note',
    badges: [{ text: 'Badge text', title: 'Badge title' }],
    tools: [{ label: 'Tool label', disabled: 'Tool disabled' }],
  };
  const map = {
    'Tool title': '工具标题',
    'Tool meta': '工具元信息',
    'Tool note': '工具说明',
    'Badge text': '徽标',
    'Badge title': '徽标说明',
    'Tool label': '工具标签',
    'Tool disabled': '工具不可用',
  };
  const out = translateViewProps('tool', props, true, false, translator(map));
  expect(out.title).toBe('工具标题');
  expect(out.meta).toBe('工具元信息');
  expect(out.note).toBe('工具说明');
  expect(out.badges[0].text).toBe('徽标');
  expect(out.tools[0].label).toBe('工具标签');
  expect(out.target).toBe('raw target');
  expect(out.command).toBe('rm -rf /tmp/example');
  expect(out.intent).toBe('raw intent');
  expect(out.children).toBe(children);
  expect(out.name).toBe('bash');
});

test('keeps content roles opaque and ignores otherwise-valid display fields', () => {
  const props = {
    role: 'omp.transcript',
    title: 'Settings',
    aria: 'Settings',
    text: 'Settings',
    spans: [{ t: 'Settings', s: 'muted' }],
  };
  const translate = () => 'WRONG';
  expect(translateViewProps('text', props, true, false, translate)).toBe(props);
  expect(translateViewProps('card', props, true, false, translate)).toBe(props);
});

test('translates only explicit terminal display fields', () => {
  const props = {
    role: 'omp.model-hub',
    title: 'Model hub',
    term: {
      title: 'Terminal title',
      empty: 'No models available',
      notes: ['raw note'],
      hub: { title: 'Raw nested title' },
      browser: { heading: 'Raw browser heading' },
      labels: { title: 'Raw label title' },
    },
  };
  const map = {
    'Model hub': '模型中心',
    'Terminal title': '终端标题',
    'No models available': '没有可用模型',
    'raw note': 'WRONG',
    'Raw nested title': 'WRONG',
    'Raw browser heading': 'WRONG',
    'Raw label title': 'WRONG',
  };
  const out = translateViewProps('col', props, true, false, translator(map));
  expect(out.title).toBe('模型中心');
  expect(out.term.title).toBe('终端标题');
  expect(out.term.empty).toBe('没有可用模型');
  expect(out.term.notes).toBe(props.term.notes);
  expect(out.term.hub).toBe(props.term.hub);
  expect(out.term.browser).toBe(props.term.browser);
  expect(out.term.labels).toBe(props.term.labels);
});

test('translates disabled notes and text placeholders without changing native control values', () => {
  const input = {
    k: 'prefs',
    p: {
      query: 'Keep query',
      editing: { row: 'model.key', draft: 'Keep draft' },
      pages: [{ id: 'general', label: 'General', disabled: 'Page disabled' }],
      sections: [{
        id: 'model',
        rows: [{
          id: 'model.key',
          label: 'API key',
          disabled: 'Row disabled',
          control: {
            k: 'text',
            value: 'Keep value',
            placeholder: 'Enter a key',
          },
        }, {
          id: 'model.choice',
          control: {
            k: 'choice',
            value: 'keep-value',
            options: [{ value: 'keep-option', label: 'Visible option', detail: 'Option detail' }],
          },
        }],
      }],
    },
  };
  const map = {
    General: '常规',
    'Page disabled': '页面不可用',
    'API key': 'API 密钥',
    'Row disabled': '设置项不可用',
    'Enter a key': '输入密钥',
    'Visible option': '可见选项',
    'Option detail': '选项说明',
    'Keep value': 'WRONG',
    'Keep query': 'WRONG',
    'Keep draft': 'WRONG',
  };
  const out = translateNativePrefs(input, translator(map));
  const rows = out.p.sections[0].rows;
  expect(out.p.pages[0].label).toBe('常规');
  expect(out.p.pages[0].disabled).toBe('页面不可用');
  expect(rows[0].label).toBe('API 密钥');
  expect(rows[0].disabled).toBe('设置项不可用');
  expect(rows[0].control.placeholder).toBe('输入密钥');
  expect(rows[0].control.value).toBe('Keep value');
  expect(rows[1].control.options[0].label).toBe('可见选项');
  expect(rows[1].control.options[0].detail).toBe('选项说明');
  expect(rows[1].control.options[0].value).toBe('keep-option');
  expect(out.p.query).toBe('Keep query');
  expect(out.p.editing.draft).toBe('Keep draft');
  expect(input.p.pages[0].disabled).toBe('Page disabled');
});

test('syncs localized display overrides while preserving stored values and custom overrides', () => {
  const input = {
    k: 'prefs',
    p: {
      term: {
        values: {
          'composer.bar': 'Mode → Folder → Branch → Pull request',
          'composer.shape': 'band',
          'composer.enabled': 'false',
          'custom.list': 'Mode → Raw',
          'text.value': 'Mode',
        },
      },
      sections: [{
        id: 'appearance',
        rows: [{
          id: 'composer.bar',
          label: 'Composer Bar',
          control: {
            k: 'multi',
            values: ['mode', 'path', 'git', 'pr'],
            ordered: true,
            options: [
              { value: 'mode', label: 'Mode' },
              { value: 'path', label: 'Folder' },
              { value: 'git', label: 'Branch' },
              { value: 'pr', label: 'Pull request' },
            ],
          },
        }, {
          id: 'composer.shape',
          control: {
            k: 'choice',
            value: 'band',
            options: [{ value: 'band', label: 'Status Band (Default)' }],
          },
        }, {
          id: 'composer.enabled',
          control: { k: 'switch', on: false },
        }, {
          id: 'custom.list',
          control: {
            k: 'multi',
            values: ['mode'],
            ordered: true,
            options: [{ value: 'mode', label: 'Mode' }],
          },
        }],
      }],
    },
  };
  const map = {
    Mode: '模式',
    Folder: '文件夹',
    Branch: '分支',
    'Pull request': '拉取请求',
    'Status Band (Default)': '状态栏式（默认）',
    'Composer Bar': '输入区状态栏',
  };

  const out = translateNativePrefs(input, translator(map));
  expect(out.p.term.values['composer.bar']).toBe('模式 → 文件夹 → 分支 → 拉取请求');
  expect(out.p.term.values['composer.shape']).toBe('状态栏式（默认）');
  expect(out.p.term.values['composer.enabled']).toBe('关闭');
  expect(out.p.term.values['custom.list']).toBe('Mode → Raw');
  expect(out.p.term.values['text.value']).toBe('Mode');
  expect(out.p.sections[0].rows[0].control.values).toEqual(['mode', 'path', 'git', 'pr']);
  expect(out.p.sections[0].rows[0].control.options.map(option => option.value))
    .toEqual(['mode', 'path', 'git', 'pr']);
  expect(out.p.sections[0].rows[1].control.value).toBe('band');
  expect(out.p.sections[0].rows[2].control.on).toBe(false);
  expect(input.p.term.values['composer.bar']).toBe('Mode → Folder → Branch → Pull request');
});

test('keeps setup provider rows opaque while localizing fixed prefs hints', () => {
  const providerRow = '│ Anthropic (Claude Pro/Max) │';
  const providerState = translationState({
    [providerRow]: providerRow,
    Max: '最大',
    plan: '计划',
  });
  const providerBlock = { rows: [providerRow], hits: [] };
  const providerNode = { props: () => ({ role: 'omp.setup.body' }) };
  expect(translatePainterBlock(providerState, 'omp.setup.body', 'col', providerBlock, providerNode))
    .toBe(providerBlock);
  expect(providerBlock.rows[0]).toBe(providerRow);

  const hint = '⏎/␣ 更改 · ⇥ to jump sections · ←/→ to switch tabs · Type to search';
  const hintState = translationState({
    'to jump sections': '跳转分区',
    'to switch tabs': '切换标签页',
    'Type to search': '输入以搜索',
  });
  const hintNode = { props: () => ({ role: 'omp.prefs', term: {} }) };
  const hintBlock = {
    rows: ['╭────╮', '│      │', '│      │', hint, '╰────╯'],
    hits: [],
  };
  const out = translatePainterBlock(
    hintState,
    'omp.prefs',
    'col',
    hintBlock,
    hintNode,
  );
  expect(out.rows[3]).toContain('跳转分区');
  expect(out.rows[3]).toContain('切换标签页');
  expect(out.rows[3]).toContain('输入以搜索');
  expect(Bun.stringWidth(out.rows[3])).toBe(Bun.stringWidth(hint));
});

test('preserves ANSI-styled settings input and other mixed painter rows', () => {
  const roles = [
    'omp.prefs',
    'omp.prefs.editor',
    'omp.prefs.preview.status',
    'omp.status',
    'omp.setup',
    'omp.setup.body',
    'omp.usage.step',
  ];
  for (const role of roles) {
    const state = translationState({ Settings: '设置' });
    const row = '\x1b[1mSettings\x1b[0m';
    const block = { rows: [row], hits: [] };
    const node = { props: () => ({ role, term: {} }) };
    expect(translatePainterBlock(state, role, 'col', block, node)).toBe(block);
    expect(block.rows[0]).toBe(row);
    expect(state.misses.size).toBe(0);
  }
});

test('only translates whole fixed rows in broad model painters', () => {
  const state = translationState({ Models: '模型' });
  const dynamic = 'Read more and inspect Settings';
  const block = { rows: [dynamic, 'Models'], hits: [] };
  const node = { props: () => ({ role: 'omp.model-hub', term: {} }) };
  const out = translatePainterBlock(state, 'omp.model-hub', 'picker', block, node);
  expect(out.rows[0]).toBe(dynamic);
  expect(out.rows[1]).not.toBe('Models');
});

test('keeps content painters unchanged even when user data equals a fixed label', () => {
  const cases = [
    ['omp.app.git', ' Commit'],
    ['omp.app.git.side', ' Description'],
    ['omp.jobs.sheet', ' Running'],
    ['omp.usage.dashboard', ' Details'],
    ['omp.usage.step', 'Settings'],
  ];
  for (const [role, row] of cases) {
    const state = translationState({ Settings: '设置' });
    const block = { rows: [row], hits: [] };
    const node = { props: () => ({ role, term: {} }) };
    expect(translatePainterBlock(state, role, 'col', block, node)).toBe(block);
    expect(block.rows[0]).toBe(row);
  }
});

test('localizes fixed rewind labels without rewriting transcript rows', () => {
  const state = translationState({
    Rewind: '回退',
    rewind: '回退',
    'pick the point to continue from': '选择继续的位置',
    cancel: '取消',
    'earlier turns': '更早的轮次',
  });
  const transcript = 'Earlier user turn mentioning Rewind and cancel';
  const block = {
    rows: [
      '╭────╮',
      ' ↶ Rewind · pick the point to continue from',
      transcript,
      ' Enter rewind · Esc cancel · a earlier turns',
      '╰────╯',
    ],
    hits: [],
  };
  const node = { props: () => ({ role: 'omp.rewind.bar', term: {} }) };
  const out = translatePainterBlock(state, 'omp.rewind.bar', 'row', block, node);
  expect(out.rows[1]).toContain('回退');
  expect(out.rows[1]).toContain('选择继续的位置');
  expect(out.rows[2]).toBe(transcript);
  expect(out.rows[3]).toContain('回退');
  expect(out.rows[3]).toContain('取消');
  expect(out.rows[3]).toContain('更早的轮次');
  expect(state.misses.size).toBe(0);
});

test('never translates clickable item rows in a terminal picker', () => {
  const state = translationState({ 'Model name': '模型名称' });
  const row = '  Model name';
  const block = {
    rows: [row],
    hits: [{ row: 0, item: 'model-id', act: 'pick' }],
  };
  const node = { props: () => ({ role: 'omp.model-picker' }) };
  expect(translatePainterBlock(state, 'omp.model-picker', 'picker', block, node)).toBe(block);
});

function viewNode(kind, props, children = []) {
  return {
    kind,
    props: () => props,
    children: () => children,
  };
}

function decorateSurface(roots, state) {
  const surface = {
    main: () => roots,
    dock: () => [],
    layer: () => [],
  };
  localizeSurface(surface, state, () => 0, () => {});
  const warm = node => {
    for (const child of node.children()) warm(child);
  };
  for (const root of surface.main()) warm(root);
}

test('stops chrome inheritance at error and mixed-dialog content boundaries', () => {
  const state = translationState({ Settings: '设置', Details: '详情', Approve: '批准' });
  const errorMessage = viewNode('text', { spans: [{ t: 'Settings', s: 'error' }] });
  const detailsButton = viewNode('button', { role: 'omp.btn', text: 'Details' });
  const banner = viewNode(
    'row',
    { role: 'omp.errorBanner', term: { message: 'Settings' } },
    [errorMessage, detailsButton],
  );
  decorateSurface([banner], state);
  expect(banner.props().term.message).toBe('Settings');
  expect(errorMessage.props().spans).toEqual([{ t: 'Settings', s: 'error' }]);
  expect(detailsButton.props().text).toBe('详情');
  expect(state.misses.size).toBe(0);

  const question = viewNode('text', { spans: [{ t: 'Settings', s: 'muted' }] });
  const overlay = viewNode(
    'col',
    { role: 'omp.overlay.btw', term: { title: '/btw Settings' } },
    [question],
  );
  decorateSurface([overlay], state);
  expect(overlay.props().term.title).toBe('/btw Settings');
  expect(question.props().spans).toEqual([{ t: 'Settings', s: 'muted' }]);
  expect(state.misses.size).toBe(0);

  const command = viewNode('text', { role: 'omp.approval.details', spans: [{ t: 'Settings' }] });
  const approve = viewNode('button', { role: 'omp.btn', text: 'Approve' });
  const approval = viewNode(
    'col',
    { role: 'omp.approval', term: { title: 'Settings' } },
    [command, approve],
  );
  decorateSurface([approval], state);
  expect(approval.props().term.title).toBe('Settings');
  expect(command.props().spans).toEqual([{ t: 'Settings' }]);
  expect(approve.props().text).toBe('批准');
  expect(state.misses.size).toBe(0);

  const arbitraryNotice = viewNode('row', {
    role: 'omp.notice.warning',
    term: { line: { label: 'Warning', message: 'Settings' } },
  });
  decorateSurface([arbitraryNotice], state);
  expect(arbitraryNotice.props().term.line.message).toBe('Settings');
  expect(state.misses.size).toBe(0);

  const startupWarning = 'No default model selected. Use /login, set an API key environment variable, or select a local model with /model or --model.';
  const knownNoticeState = translationState({ Warning: '警告', [startupWarning]: '未选择默认模型。' });
  const knownNotice = viewNode('row', {
    role: 'omp.notice.warning',
    term: { line: { label: 'Warning', message: startupWarning } },
  });
  decorateSurface([knownNotice], knownNoticeState);
  expect(knownNotice.props().term.line.label).toBe('警告');
  expect(knownNotice.props().term.line.message).toBe('未选择默认模型。');
  expect(knownNoticeState.misses.size).toBe(0);
});

test('translates only structured notice labels and leaves their bodies untouched', () => {
  const map = { Warning: '警告', Error: '错误' };
  const line = {
    role: 'omp.notice.warning',
    term: { line: { label: 'Warning', message: 'Use Error: in logs' } },
  };
  const out = translateViewProps('row', line, true, false, translator(map));
  expect(out.term.line).toEqual({ label: '警告', message: 'Use Error: in logs' });

  const box = {
    role: 'omp.notice.error',
    term: { box: { header: 'Error', body: ['Warning: user text'] } },
  };
  const boxOut = translateViewProps('card', box, true, false, translator(map));
  expect(boxOut.term.box).toEqual({ header: '错误', body: ['Warning: user text'] });

  const state = translationState(map);
  const block = { rows: [' Warning: Use Error: in logs'], hits: [] };
  const node = { props: () => ({ role: 'omp.notice.warning', term: {} }) };
  expect(translatePainterBlock(state, 'omp.notice.warning', 'row', block, node)).toBe(block);
});

test('keeps form errors and plugin content opaque while localizing safe field labels', () => {
  const state = translationState({ Settings: '设置', Description: '说明' });
  const label = viewNode('text', { spans: [{ t: 'Settings' }], term: { slot: 'label' } });
  const description = viewNode('text', { spans: [{ t: 'Description' }], term: { slot: 'description' } });
  const error = viewNode('text', { spans: [{ t: 'Settings' }], term: { slot: 'error' } });
  const preview = viewNode('text', { spans: [{ t: 'Settings' }], term: { slot: 'preview' } });
  const field = viewNode('col', { role: 'omp.form.field' }, [label, description, error, preview]);
  decorateSurface([field], state);
  expect(label.props().spans).toEqual([{ t: '设置' }]);
  expect(description.props().spans).toEqual([{ t: '说明' }]);
  expect(error.props().spans).toEqual([{ t: 'Settings' }]);
  expect(preview.props().spans).toEqual([{ t: 'Settings' }]);
  expect(state.misses.size).toBe(0);

  const pluginLabel = viewNode('text', { spans: [{ t: 'Settings' }], term: { slot: 'label' } });
  const pluginField = viewNode('col', { role: 'omp.form.field' }, [pluginLabel]);
  const pluginView = viewNode(
    'col',
    { role: 'omp.overlay.plugin-settings', title: 'Settings' },
    [pluginField],
  );
  decorateSurface([pluginView], state);
  expect(pluginView.props().title).toBe('Settings');
  expect(pluginLabel.props().spans).toEqual([{ t: 'Settings' }]);
  expect(state.misses.size).toBe(0);
});

test('leaves content roles and their tool payloads byte-for-byte intact', () => {
  for (const role of ['omp.presented', 'omp.tool.bash', 'omp.transcript']) {
    const props = {
      role,
      title: 'Settings',
      meta: 'Settings',
      target: 'Settings',
      text: 'Settings',
    };
    const translate = () => 'WRONG';
    expect(translateViewProps('tool', props, true, false, translate)).toBe(props);
    expect(translateViewProps('text', props, true, false, translate)).toBe(props);
  }
});

test('never rewrites data-heavy painters or records their rows as misses', () => {
  const roles = [
    'omp.app.git',
    'omp.app.git-narrow',
    'omp.app.git.side',
    'omp.copy',
    'omp.info',
    'omp.jobs.sheet',
    'omp.usage.dashboard',
    'omp.oauth',
    'omp.mcpAddWizard',
    'omp.recap',
    'omp.toast.status',
    'omp.footer',
    'omp.status.top',
    'omp.setup.model',
    'omp.form.field',
    'omp.login',
    'omp.model-picker',
  ];
  for (const role of roles) {
    const state = translationState({ Settings: '设置' });
    const block = { rows: ['Settings'], hits: [] };
    const node = { props: () => ({ role, term: {} }) };
    expect(translatePainterBlock(state, role, 'col', block, node)).toBe(block);
    expect(block.rows).toEqual(['Settings']);
    expect(state.misses.size).toBe(0);
  }
});

test('preserves linked welcome tips while translating the surrounding wording', () => {
  const source = [
    { t: 'Psst, omp has a natural habitat 🐦 ', s: 'muted' },
    { t: 'tern', href: 'https://scl.so/tern' },
  ];
  const props = { role: 'omp.welcome', term: { tip: source } };
  const map = { 'Psst, omp has a natural habitat 🐦': 'OMP 可搭配 🐦' };
  const out = translateViewProps('card', props, true, false, text => {
    const trimmed = text.trim();
    const translated = map[trimmed];
    return translated === undefined ? text : text.replace(trimmed, translated);
  });
  expect(out.term.tip).toEqual([
    { t: 'OMP 可搭配 🐦 ', s: 'muted' },
    { t: 'tern', href: 'https://scl.so/tern' },
  ]);
  expect(out.term.tip[1]).toBe(source[1]);
  expect(source[0].t).toBe('Psst, omp has a natural habitat 🐦 ');
});

test('dictionary templates keep placeholder names and order intact', async () => {
  const dict = await Bun.file(new URL('../omp-di18n/omp-di18n.zh-CN.json', import.meta.url)).json();
  for (const [key, value] of Object.entries(dict)) {
    const keyPlaceholders = [...key.matchAll(/\$\{[^}]+\}/g)].map(match => match[0]);
    const valuePlaceholders = [...value.matchAll(/\$\{[^}]+\}/g)].map(match => match[0]);
    expect({
      key,
      placeholders: valuePlaceholders,
    }).toEqual({
      key,
      placeholders: keyPlaceholders,
    });
  }
});
