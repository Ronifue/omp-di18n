import { localizeSurface, translatePainterBlock } from '../omp-di18n/omp-di18n.ts';

const agentRoot = 'packages/coding-agent/src';

function collectCommands(agent, add) {
  const { BUILTIN_SLASH_COMMAND_DEFS: commands, buildTuiBuiltinSlashCommands } = agent('slash-commands/builtin-registry.ts');
  const { buildEffortArgumentCompletions } = agent('slash-commands/builtin-completions.ts');
  const { Settings } = agent('config/settings.ts');
  for (const command of commands) {
    const source = 'commands.' + command.name;
    add(source + '.description', command.description);
    for (const sub of command.subcommands ?? []) add(source + '.' + sub.name + '.description', sub.description);
  }
  const effort = commands.find(command => command.name === 'effort');
  const levels = effort.subcommands.map(sub => sub.name);
  for (const level of levels) {
    const viewSession = { configuredThinkingLevel: () => level, getAvailableEffortSelectors: () => [level] };
    const [current] = buildEffortArgumentCompletions({ ctx: { viewSession } })('');
    add('commands.effort.current.' + level, current.description);
    add('commands.effort.state.' + level, effort.getTuiAutocompleteDescription({ ctx: { viewSession } }));
  }

  const seen = new Set();
  const menus = new Map();
  function sample(profile, overrides = {}, context = {}, state = {}) {
    const settings = Settings.isolated(overrides);
    const session = {
      settings, scheduledPrompts: { prompts: [] },
      getGoalModeState: () => undefined, getContextUsage: () => undefined,
      getAdvisorStats: () => ({ active: false, configured: false }),
      getActiveToolNames: () => [], getAllToolNames: () => [], getAsyncJobSnapshot: () => undefined,
      isFastModeEnabled: () => false, isUltrafastModeEnabled: () => false,
      configuredThinkingLevel: () => undefined, getAvailableEffortSelectors: () => levels,
      ...state,
    };
    const ctx = {
      settings, session, viewSession: session, todoPhases: [], collabController: {},
      oauthManualInput: { hasPending: () => false }, ...context,
    };
    const menu = buildTuiBuiltinSlashCommands({ ctx }, () => {});
    for (const command of menu) {
      const source = 'commands.' + command.name;
      const detail = command.getAutocompleteDescription?.();
      const key = source + ':' + detail;
      if (detail && !seen.has(key)) {
        seen.add(key);
        add(source + '.live.' + profile, detail);
      }
      if (profile === 'default') {
        for (const item of command.getInlineArgumentCompletions?.('') ?? []) {
          if (item.description) add(source + '.inline.' + item.value, item.description);
        }
      }
      if ((profile === 'default' && command.name === 'dose') ||
          (command.name === 'reload' && (profile === 'default' || profile === 'active'))) {
        for (const item of command.getArgumentCompletions('') ?? []) {
          add(source + '.args.' + profile + '.' + item.value.trim(), item.description);
        }
      }
    }
    menus.set(profile, menu);
  }
  sample('default');
  sample('disabled', { 'plan.enabled': false, 'goal.enabled': false, 'browser.enabled': false });
  sample('vibe', {}, { vibeModeEnabled: true, collabGuest: {} });
  sample('precise', {}, { preciseModeEnabled: true, collabGuest: { readOnly: true } });
  sample('goal', {}, { goalModeEnabled: true, loopModeEnabled: true, loopModePaused: true });
  sample('active', { 'browser.headless': false, skillful: false, extendedContext: true }, {
    planModeEnabled: true, loopModeEnabled: true, collabController: { host: { participants: [{}, {}] } },
    todoPhases: [{ tasks: [{ status: 'in_progress' }, { status: 'completed' }] }],
    oauthManualInput: { hasPending: () => true },
  }, {
    isStreaming: true, headChangeHeld: true, scheduledPrompts: { prompts: [{}] },
    getContextUsage: () => ({ percent: 25, tokens: 50, contextWindow: 200 }),
    getAdvisorStats: () => ({ active: true, advisors: [{}, {}] }),
    getActiveToolNames: () => ['read'], getAllToolNames: () => ['read', 'edit'],
    getAsyncJobSnapshot: () => ({ running: [{}], recent: [{}] }), isFastModeEnabled: () => true,
  });
  return menus;
}

function collectSheet(node, source, record) {
  const props = node.props();
  if (props.head) record('heading', source, props.head);
  if (props.title) record('heading', source + '.title', props.title);
  if (props.text) record('heading', source + '.text', props.text);
  if (node.kind === 'table') {
    for (const col of props.cols) record('heading', col.id, col.head);
    for (const row of props.rows) {
      for (const [column, spans] of Object.entries(row.cells)) {
        for (const [part, span] of spans.entries()) {
          if (span.s === 'code' || span.s === 'key') continue;
          record('span.' + column, [source, row.id, part].join('.'), span.t.trim());
        }
      }
    }
  }
  for (const [index, child] of node.children().entries()) collectSheet(child, source + '.' + index, record);
}

function collectHotkeys(agent, createRoot, add) {
  const { KeybindingsManager } = agent('config/keybindings/keybindings.ts');
  const { hotkeyGroups } = agent('ui/keys/hotkeys.ts');
  const { HotkeysSheet } = agent('ui/overlays/panels/hotkeys-sheet.tsx');
  const seen = new Set();
  function record(kind, source, text) {
    const key = kind + ':' + text;
    if (!/[a-z]/i.test(text) || seen.has(key)) return;
    seen.add(key);
    add('hotkeys.' + kind + '.' + source, text);
  }
  const profiles = {
    bound: {
      'app.exit': ['ctrl+d', 'ctrl+q'], 'tui.editor.deleteCharForward': ['ctrl+d'],
      'app.stt.pushToTalk': ['space'], 'app.plan.toggle': [],
    },
    unbound: { 'app.stt.pushToTalk': [] },
  };
  for (const [profile, bindings] of Object.entries(profiles)) {
    const keybindings = new KeybindingsManager(bindings);
    for (const [index, group] of hotkeyGroups(keybindings).entries()) {
      for (const [row, item] of group.rows.entries()) record('action', [profile, index, row].join('.'), item.action);
    }
    createRoot(dispose => {
      try {
        collectSheet(HotkeysSheet({ keybindings, onClose() {} }), profile, record);
      } finally {
        dispose();
      }
    });
  }
  return new KeybindingsManager(profiles.bound);
}

async function collectTips(agent, add, root) {
  const { tipText, welcomeTip } = agent('ui/welcome/tips.ts');
  const tips = await Bun.file(root + '/' + agentRoot + '/ui/welcome/tips.txt').text();
  add('welcome.nag', welcomeTip({ preset: 'unicode', tern: false, nagRoll: 0, tipRoll: 0 }));
  const lines = tips.split('\n').map(line => line.trim().replace(/^\[NO-TERN\]\s*/, ''));
  for (const [index, tip] of lines.entries()) {
    if (!tip) continue;
    const seen = new Set();
    for (const preset of ['unicode', 'nerd', 'ascii']) {
      for (const platform of ['win32', 'darwin']) {
        const body = tipText(tip, { preset, platform });
        const spans = typeof body === 'string' ? [{ t: body }] : body;
        for (const [part, span] of spans.entries()) {
          const text = span.t.trim();
          if (span.href || !text || seen.has(text)) continue;
          seen.add(text);
          add(['welcome.tip', index + 1, preset, platform, part].join('.'), text);
        }
      }
    }
  }
  return lines.filter(Boolean);
}

function check(condition, location) {
  if (!condition) throw new Error('OMP menu: ' + location);
}

function translated(source, result, location) {
  check(result && source !== result && /\p{Script=Han}/u.test(result), location + ': untranslated ' + source);
  for (const command of source.match(/(?<![a-z:/])\/[a-z][a-z-]*/g) ?? []) {
    check(result.includes(command), location + ': lost command ' + command);
  }
}

function verifySpans(source, result, location) {
  if (typeof source === 'string') return translated(source, result, location);
  check(result?.length === source.length, location + ': missing spans');
  for (const [index, span] of source.entries()) {
    const next = result[index];
    if (span.href || span.s === 'key' || span.s === 'code') {
      check(Bun.deepEquals(span, next), location + ': changed key, code or link ' + span.t);
    } else if (/[a-z]/i.test(span.t)) translated(span.t, next.t, location);
  }
}

function verifyMarkdown(source, result) {
  const lines = result.split('\n');
  const code = /`(?!Disabled`)[^`]+`/g;
  for (const [index, line] of source.split('\n').entries()) {
    const next = lines[index];
    const location = 'hotkeys Markdown row ' + (index + 1);
    if (line.startsWith('**')) translated(line, next, location);
    if (!line.startsWith('| ')) continue;
    check(next?.startsWith('| '), location + ': lost table row');
    for (const token of line.match(code) ?? []) check(next.includes(token), location + ': lost key or code ' + token);
    const [key, action] = line.split(' | ');
    const [nextKey, nextAction] = next.split(' | ');
    translated(action, nextAction, location);
    if (/[a-z]/i.test(key.replace(code, ''))) translated(key, nextKey, location);
  }
}

async function verifySignIn(load, agent, state) {
  const { createSurface } = load('packages/tui/src/surface.ts');
  const { createTestTerminal } = load('packages/tui/src/testing/terminal.ts');
  const { definePainter, painterFor } = load('packages/tui/src/term/paint.ts');
  const { signInScene } = agent('ui/setup/scenes/sign-in.tsx');
  let signedIn, attempted = false, scene;
  const authStorage = {
    keys: { source: id => !signedIn ? undefined : id === signedIn ? { kind: 'oauth' } : { kind: 'env', envVar: 'OMP_TEST_KEY' } },
    credentials: { has: () => false },
    oauth: { async login(id) {
      if (!attempted) { attempted = true; throw new Error('Offline'); }
      signedIn = id;
    } },
  };
  const surface = createSurface(() => ({ main: (scene ??= signInScene.mount({ host: { authStorage }, maxLines: () => 30, finish() {} })).body }));
  const paint = painterFor({ kind: 'picker', props: () => ({}) });
  let terminal;
  try {
    const source = scene.focusTarget(surface.main()[0]).props();
    definePainter('picker', (node, context) => translatePainterBlock(state, node.props().role, 'picker', paint(node, context), node));
    localizeSurface(surface, state, () => 0, () => {});
    terminal = createTestTerminal(() => ({}), { surface, columns: 100, rows: 32 });
    const picker = scene.focusTarget(surface.main()[0]);
    terminal.focus(picker);
    const result = picker.props();
    translated(source.term.title, result.term.title, 'setup sign-in');
    for (const [position, item] of source.items.entries()) {
      const next = result.items[position];
      const label = item.id.startsWith('group:') || item.label.includes('(') ? state.dictionary.snapshot.get(item.label) ?? item.label : item.label;
      check(item.id === next.id && next.label === label, 'setup provider ' + item.id);
      translated(item.detail, next.detail, 'setup provider detail ' + item.id);
    }
    const target = source.items.findIndex(item => !item.disabled && !item.id.startsWith('group:'));
    check(target !== -1, 'no selectable sign-in provider');
    for (let index = 0; index < target; index++) terminal.press('down');
    const submit = async () => {
      terminal.press('enter');
      await Bun.sleep(0);
      terminal.render();
      return terminal.screen().join('\n');
    };
    const failure = await submit();
    check(/登录失败.*Offline/.test(failure) && /提供商.*继续/.test(failure), 'terminal sign-in failure');
    check(/无法登录.*Offline/.test(picker.props().strip.label[0].t), 'native sign-in failure');
    const success = await submit();
    check(/已登录.*\(login\)/.test(success) && success.includes('凭据已保存'), 'terminal sign-in status');
    const configured = picker.props().items;
    check(configured.some(item => item.detail === '已登录 · login') &&
      configured.some(item => item.detail === 'API 密钥 · env: OMP_TEST_KEY'), 'native sign-in status or source');
    return source.items.length;
  } finally {
    definePainter('picker', paint);
    scene.dispose();
    if (terminal) terminal.dispose();
    else surface.dispose();
  }
}

async function verifyMenus(load, agent, root, snapshot, commands, keybindings, tips) {
  const { createSurface } = load('packages/tui/src/surface.ts');
  const { hotkeysSheetView, reportPanelView, reportSheetView, markdownView } = agent('modes/controllers/command-views.tsx');
  const { buildHotkeysMarkdown } = agent('ui/keys/hotkeys.ts');
  const { Welcome } = agent('ui/welcome/welcome.tsx');
  const { tipText } = agent('ui/welcome/tips.ts');
  const { CompletionPopup } = agent('ui/composer/completion-popup.tsx');
  const { CombinedAutocompleteProvider } = agent('autocomplete/autocomplete.ts');
  const menus = [];
  for (const [profile, menu] of commands) {
    const provider = new CombinedAutocompleteProvider(menu, root);
    const { items } = await provider.getSuggestions(['/'], 0, 1);
    menus.push({ profile, items });
  }
  const items = menus.flatMap(menu => menu.items);
  const keys = () => ({ preset: 'unicode', platform: 'win32' });
  const state = { enabled: true, dictionary: { snapshot }, stats: { translated: 0, missed: 0 } };
  const surface = createSurface(() => ({
    main: [reportPanelView({ title: 'Keyboard Shortcuts', closeKey: 'Esc', onClose() {},
      body: markdownView(buildHotkeysMarkdown(keybindings)) }),
      ...tips.map(tip => Welcome({ version: () => '1', update: () => null, tip: () => tip, keys, introStart: () => null }))],
    layer: [reportSheetView(hotkeysSheetView({ keybindings, onClose() {} }),
      { page: false, role: 'omp.overlay.hotkeys', head: 'Keyboard shortcuts' }),
      ...menus.map(({ items }) => CompletionPopup({ items, selected: 0, mark: '', caret: 'line/input', maxLines: 10, onPick() {},
        term: { columns: [12, 32], descriptionRows: 2 } }))],
  }));
  try {
    const walk = node => [node, ...node.children().flatMap(walk)];
    const nodes = () => [...surface.main(), ...surface.layer()].flatMap(walk);
    const before = nodes().map(node => node.props());
    localizeSurface(surface, state, () => 0, () => {});
    let tables = 0, markdown = 0, cards = 0, popups = 0, lastTip;
    for (const [index, node] of nodes().entries()) {
      const source = before[index], result = node.props();
      if (source.head) translated(source.head, result.head, source.role);
      if (node.kind === 'md') {
        verifyMarkdown(source.text, result.text);
        markdown++;
      } else if (node.kind === 'table') {
        for (const [col, column] of source.cols.entries()) translated(column.head, result.cols[col].head, 'hotkeys header');
        for (const [row, entry] of source.rows.entries()) {
          for (const [name, spans] of Object.entries(entry.cells)) {
            verifySpans(spans, result.rows[row].cells[name], 'hotkeys ' + tables + '.' + row + '.' + name);
          }
        }
        tables++;
      } else if (node.kind === 'item') {
        const name = '/' + node.key();
        check(node.key() === items[popups++].value && Bun.deepEquals(source.label, result.label) &&
          result.term.label === source.term.label, 'changed command ' + name);
        verifySpans(source.detail, result.detail, name + ' native');
        if (source.value) verifySpans(source.value, result.value, name + ' native state');
        translated(source.term.detail, result.term.detail, name + ' terminal');
      } else if (source.role === 'omp.welcome.tip-text') {
        check(Bun.deepEquals(lastTip, result.text ?? result.spans), 'welcome ' + cards + ': inconsistent native tip');
      } else if (source.role === 'omp.welcome') {
        const tip = tips[cards++];
        lastTip = result.term.tip;
        verifySpans(source.term.tip, lastTip, 'welcome ' + cards);
        for (const placeholder of tip.match(/\{(?:keys?|tap):[^}]+\}/g) ?? []) {
          const key = tipText(placeholder, keys());
          const text = typeof lastTip === 'string' ? lastTip : lastTip.map(span => span.t).join('');
          check(text.includes(key), 'welcome ' + cards + ': lost key ' + key);
        }
      }
    }
    check(tables && markdown && cards === tips.length && popups === items.length && popups, 'missing menu nodes');
    const providers = await verifySignIn(load, agent, state);
    return { commands: new Set(items.map(item => item.value)).size, profiles: menus.map(menu => menu.profile), tips: cards, providers };
  } finally {
    surface.dispose();
  }
}

export async function collectMenuCopy(load, add, root) {
  const agent = path => load(agentRoot + '/' + path);
  const { createRoot } = load('packages/tui/src/index.ts');
  const { getOAuthProviders } = load('packages/ai/src/registry/oauth/index.ts');
  for (const provider of getOAuthProviders()) {
    const source = 'setup.provider.' + provider.id;
    if (provider.loginGroup) add(source + '.group', provider.loginGroup.label);
    if (/\(|API key|Sign in/i.test(provider.name)) add(source + '.name', provider.name);
  }
  const commands = collectCommands(agent, add);
  const bindings = collectHotkeys(agent, createRoot, add);
  const tips = await collectTips(agent, add, root);
  return snapshot => verifyMenus(load, agent, root, snapshot, commands, bindings, tips);
}
