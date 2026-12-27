import { localizeSurface, translatePainterBlock } from '../omp-di18n/omp-di18n.ts';

const widths = [100, 80, 60, 50];

function check(condition, location) {
  if (!condition) throw new Error('OMP settings: ' + location);
}

function verifyScreen(terminal, location, ...texts) {
  for (const columns of widths) {
    terminal.resize(columns, 24);
    const lines = terminal.screen();
    check(lines.every(line => Bun.stringWidth(line) <= columns), location + ' overflows ' + columns + ' columns');
    const visible = lines.join('\n');
    for (const text of texts) check(visible.includes(text), location + ' at ' + columns + ' columns: missing ' + text);
  }
}

function verifyRow(source, rendered, term, snapshot, preserved) {
  const { id, control } = source;
  check(rendered?.id === id, id + ': row missing or moved');
  const checkText = (original, actual, label) => {
    if (/[a-z]/i.test(original) && !preserved(original)) {
      check(actual !== original && /\p{Script=Han}/u.test(actual), label + ': untranslated ' + original);
    }
  };
  for (const field of ['label', 'hint', 'warning', 'defaultLabel']) {
    if (source[field]) {
      const original = id === 'providers.maxInFlightRequests' && source[field] === '[object Object]' ? 'Unlimited' : source[field];
      check(rendered[field] === snapshot.translate(original), id + '.' + field);
      if (field !== 'defaultLabel' || control.k !== 'text') checkText(original, rendered[field], id + '.' + field);
    }
  }
  for (const field of ['k', 'on', 'value', 'values', 'act']) {
    check(Bun.deepEquals(control[field], rendered.control[field]), id + ': changed control.' + field);
  }
  for (const [index, option] of (control.options ?? []).entries()) {
    const actual = rendered.control.options[index];
    const key = id + '[' + option.value + ']';
    check(actual?.value === option.value, key + ': changed option value');
    const userLabel = id === 'theme.dark' || id === 'theme.light' || (id === 'live.inputDevice' && option.value !== '');
    if (userLabel) check(actual.label === option.label, key + ': changed user label');
    else checkText(option.label, actual.label, key + '.label');
    if (option.detail) {
      check(actual.detail === snapshot.translate(option.detail), key + '.detail');
      checkText(option.detail, actual.detail, key + '.detail');
    }
    if (control.k === 'choice' && option.value === control.value) check(term.values[id] === actual.label, key + ': terminal display');
  }
  if (control.k === 'multi' && control.values.length) {
    const labels = control.values.map(value => rendered.control.options.find(option => option.value === value).label);
    check(term.values[id] === labels.join(control.ordered ? ' → ' : ', '), id + ': selected labels or order');
  }
}

function verifyEditors(terminal, root, values, zh) {
  const query = 'not-a-setting-2 matches';
  terminal.paste(query);
  verifyScreen(terminal, 'empty search', query, zh('0 matches'), zh('No matching settings'));
  terminal.press('escape');
  const displays = {
    'live.inputDevice': zh('System default'),
    'auth.unpausedProviders': zh('none'),
    'providers.maxInFlightRequests': zh('Unlimited'),
  };
  for (const id of ['display.toolActivity', 'display.usage.items', 'tui.titleSpinner', 'tui.screen', 'tui.titlePrefix', ...Object.keys(displays)]) {
    terminal.resize(100, 40);
    terminal.paste(id);
    const limit = root.props().term.order.length;
    for (let step = 0; step < limit && root.props().focus !== id; step++) terminal.press('up');
    check(root.props().focus === id, id + ': search did not focus row');
    const lines = terminal.screen();
    const count = zh(limit === 1 ? '1 match' : limit + ' matches');
    check(lines.some(line => line.includes(id) && line.includes(count)), id + ': search count or query');
    check(lines.at(-2).includes(zh('to exit search')), id + ': search footer');
    const display = root.props().term.values[id];
    if (displays[id]) check(display === displays[id], id + ': expected ' + displays[id]);
    if (displays[id] || id === 'display.usage.items') {
      check(/\p{Script=Han}/u.test(display) && lines.some(line => line.includes(display)), id + ': missing translated value');
    }
    if (id === 'auth.unpausedProviders') {
      terminal.press('escape');
      continue;
    }
    terminal.press('enter');
    const { editing, sections } = root.props();
    const hints = (...keys) => check(terminal.screen().some(line => keys.every(key => line.includes(zh(key)))), id + ': ' + keys.join(' / '));
    if (id === 'providers.maxInFlightRequests') {
      check(terminal.screen().some(line => line.includes('example') && line.includes(display)), id + ': provider detail');
      hints('to edit provider', 'to go back');
      terminal.press('enter');
      check(terminal.screen().some(line => /套餐上限.+\d/.test(line)), id + ': plan limit instructions');
      terminal.press('escape');
    } else if (id === 'tui.titlePrefix') {
      hints('to save', 'to cancel', 'Clear field to unset');
      check(editing?.draft === 'Tool Activity', id + ': user draft translated');
      verifyScreen(terminal, id, id, editing.draft);
    } else {
      check(editing?.row === id, id + ': editor did not open');
      const row = sections.flatMap(section => section.rows).find(row => row.id === id);
      const selected = row.control.options.find(option => option.value === editing.option);
      hints(row.control.k === 'multi' ? 'to toggle' : 'to select', 'to go back');
      check(selected && /\p{Script=Han}/u.test(selected.label), id + ': selected option untranslated');
      verifyScreen(terminal, id, id, selected.label, ...(id === 'live.inputDevice' ? ['Screen'] : []));
    }
    if (id === 'display.toolActivity') {
      check(terminal.screen().some(line => line.includes(zh('Tool Activity'))), id + ': missing translation');
      terminal.type('zzzz');
      verifyScreen(terminal, id + ' empty options', 'zzzz', zh('No matches'));
      terminal.press('escape');
      terminal.press('enter');
      terminal.press('down');
      const next = root.props().editing.option;
      terminal.press('enter');
      check(next !== editing.option && values.get(id) === next, id + ': saved label instead of value');
    } else terminal.press('escape');
    terminal.press('escape');
  }
}

export async function verifyPrefs(load, snapshot, entries, preserved) {
  const { SettingsWindow } = load('packages/coding-agent/src/ui/overlays/settings/settings.tsx');
  const { createPluginSettingsPage } = load('packages/coding-agent/src/ui/overlays/plugins/settings.tsx');
  const { normalizeProviderMaxInFlightRequests } = load('packages/coding-agent/src/session/settings.ts');
  const { SETTING_TABS, getAllSettingDefs } = load('packages/coding-agent/src/config/settings-defs.ts');
  const { createTestTerminal } = load('packages/tui/src/testing/terminal.ts');
  const { createSurface } = load('packages/tui/src/surface.ts');
  const { Reconciler } = load('packages/tui/src/native/reconcile.ts');
  const { definePainter, painterFor } = load('packages/tui/src/term/paint.ts');
  const values = new Map(entries.map(entry => [entry.path, entry.defaultValue]));
  values.set('tui.titlePrefix', 'Tool Activity');
  const settings = { entries, get: key => values.get(key), set: (key, value) => values.set(key, value),
    normalizeProviderLimits: normalizeProviderMaxInFlightRequests };
  const runtimeOptions = new Map([['live.inputDevice', [{ value: '', label: 'System default' }, { value: 'mic-1', label: 'Screen' }]]]);
  const installed = [];
  const plugins = {
    manager: { list: async () => installed },
    createMarketplaceManager: async () => ({ listInstalledPlugins: async () => [] }),
  };
  const context = { settings, plugins, runtimeOptions, availableThemes: ['Screen'], availableThinkingLevels: ['low', 'high'],
    providers: ['example', 'coralbricks-subscription'] };
  const callbacks = { onChange() {}, onCancel() {} };
  const surface = createSurface(() => ({ layer: SettingsWindow({ context, callbacks, pluginsPage: createPluginSettingsPage }) }));
  const root = surface.layer()[0];
  const readOriginal = root.props;
  const state = { enabled: true, dictionary: { snapshot }, stats: { translated: 0, missed: 0 } };
  const painter = painterFor({ kind: 'prefs', props: () => ({}) });
  const seen = new Set();
  const zh = text => {
    const label = snapshot.translate(text);
    check(label !== text && /\p{Script=Han}/u.test(label), 'missing translation: ' + text);
    return label;
  };
  let terminal, reconciler;
  try {
    definePainter('prefs', (node, context) => translatePainterBlock(state, 'omp.prefs', 'prefs', painter(node, context), node));
    localizeSurface(surface, state, () => 0, () => {});
    terminal = createTestTerminal(() => ({}), { surface, columns: 100, rows: 24 });
    terminal.focus(root);
    reconciler = new Reconciler(surface, 'settings', { cols: () => 100, rows: () => 24, hasFeature: () => false }, () => {});
    const native = {};
    for (const page of SETTING_TABS) {
      const source = readOriginal();
      for (const op of reconciler.reconcile().ops) {
        if (op[0] === 'add' && op[4].k === 'prefs') Object.assign(native, op[4].p);
        if (op[0] === 'set' && op[1] === reconciler.idOf(root)) Object.assign(native, op[2]);
      }
      check(native.page === page && native.lead === snapshot.translate(source.lead), page + ': native page or lead');
      const term = root.props().term;
      for (const [index, section] of source.sections.entries()) {
        const actual = native.sections[index];
        check(actual?.title === snapshot.translate(section.title), page + ': ' + section.title);
        for (const [position, row] of section.rows.entries()) {
          verifyRow(row, actual.rows[position], term, snapshot, preserved);
          seen.add(row.id);
        }
      }
      const first = native.sections[0]?.rows[0]?.label ?? zh('No settings available');
      if (page === SETTING_TABS[0]) check(terminal.screen().at(-2).includes(zh('Type to search')), page + ': footer');
      verifyScreen(terminal, page, zh(source.term.title), first);
      terminal.press('right');
    }
    for (const def of getAllSettingDefs(entries)) check(seen.has(def.path), 'missing ' + def.path);
    await Bun.sleep(0);
    verifyScreen(terminal, 'plugins empty', zh('No plugins installed'), 'omp plugin install');
    installed.push({ name: 'Settings', version: '1.0.0', enabled: true, manifest: { description: 'Tool Activity' } });
    terminal.press('left');
    terminal.press('right');
    await Bun.sleep(0);
    verifyScreen(terminal, 'installed plugins', 'Settings', zh('configure'), zh('go back'));
    const plugin = root.props().sections[0].rows[0];
    check(plugin.label === 'Settings' && plugin.hint.startsWith(zh('Enabled')) && plugin.control.label === zh('Configure'), 'native plugin name, status or action');
    terminal.press('enter');
    await Bun.sleep(0);
    verifyScreen(terminal, 'plugin detail', 'Settings', 'Tool Activity', zh('Enabled'), zh('On'), zh('Edit'), zh('go back'));
    for (const columns of [50, 100]) {
      terminal.resize(columns, 24);
      check(terminal.screen().some(line => ['to change', 'Type to search', 'to cancel'].every(key => line.includes(zh(key)))),
        'plugin keyboard hints at ' + columns + ' columns');
    }
    check(root.props().lead === 'Tool Activity', 'native plugin description was translated');
    const toggle = root.props().sections[0].rows[0];
    check(toggle.control.on && toggle.label === zh('Enabled') && /\p{Script=Han}/u.test(toggle.hint), 'native plugin toggle');
    verifyScreen(terminal, 'plugin instructions', toggle.hint.slice(0, 8));
    terminal.press('escape');
    terminal.press('right');
    verifyEditors(terminal, root, values, zh);
    return { pages: SETTING_TABS.length + 1, rows: seen.size, widths };
  } finally {
    definePainter('prefs', painter);
    reconciler?.dispose();
    if (terminal) terminal.dispose();
    else surface.dispose();
  }
}
