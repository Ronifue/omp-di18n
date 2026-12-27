import * as path from 'node:path';

export function settingsEntries(load) {
  const { orderedSettings } = load('packages/coding-agent/src/config/all-settings.ts');
  return orderedSettings().filter(setting => setting.ui).map(setting => ({
    path: setting.id, type: setting.type, ui: setting.ui, defaultValue: setting.default,
    enumValues: setting.enumValues, credential: setting.isCredential,
  }));
}

function descriptionSamples(load, entries) {
  const { currentTheme, setCurrentTheme } = load('packages/tui/src/theme/runtime.ts');
  const { loadThemeSync } = load('packages/tui/src/theme/loader.ts');
  const { SYMBOL_PRESET_NAMES } = load('packages/tui/src/theme/schema.ts');
  const { setKeyHintPlatform } = load('packages/tui/src/theme/keys.ts');
  const original = currentTheme();
  const samples = new Map(entries.map(entry => [entry.path, new Map()]));
  try {
    for (const symbolPreset of SYMBOL_PRESET_NAMES) {
      setCurrentTheme(loadThemeSync('dark', { symbolPreset }));
      for (const platform of ['win32', 'darwin']) {
        setKeyHintPlatform(platform);
        for (const { path, ui } of entries) {
          const text = ui.description;
          if (!text) continue;
          const variants = samples.get(path);
          if (!variants.has(text)) variants.set(text, symbolPreset + '.' + platform);
        }
      }
    }
  } finally {
    setKeyHintPlatform(undefined);
    setCurrentTheme(original);
  }
  return samples;
}

export function collectSettings(load, entries, add) {
  const { SETTING_TABS, TAB_GROUPS, getAllSettingDefs } = load('packages/coding-agent/src/config/settings-defs.ts');
  const { SETTINGS_PAGES } = load('packages/coding-agent/src/ui/overlays/settings/pages.ts');
  const { composerShapeIds, composerShape } = load('packages/coding-agent/src/ui/styles/composer/shapes.ts');
  const visible = new Set(getAllSettingDefs(entries).map(def => def.path));
  const descriptions = descriptionSamples(load, entries);
  for (const tab of SETTING_TABS) {
    const page = SETTINGS_PAGES[tab];
    add('prefs.' + tab + '.page', page.label);
    add('prefs.' + tab + '.lead', page.lead);
    for (const group of TAB_GROUPS[tab]) add('prefs.' + tab + '.group', group);
  }
  for (const entry of entries) {
    const { ui } = entry;
    const source = [visible.has(entry.path) ? 'prefs' : 'registry', ui.tab, entry.path].join('.');
    const record = (field, text) => add(source + '.' + field, Bun.stripANSI(text).replace(/\s+/g, ' ').trim());
    record('label', ui.label);
    if (ui.warning) record('warning', ui.warning);
    const variants = descriptions.get(entry.path);
    for (const [text, profile] of variants) {
      record(variants.size === 1 ? 'description' : 'description.' + profile, text);
    }
    if (ui.options === 'runtime') continue;
    const options = ui.options ?? entry.enumValues?.map(value => ({ value, label: value })) ?? [];
    for (const option of options) {
      const key = source + '[' + option.value + ']';
      add(key + '.label', option.label);
      if (option.description) add(key + '.detail', option.description);
    }
  }
  for (const id of composerShapeIds()) {
    const shape = composerShape(id);
    add('prefs.appearance.composer.shape[' + id + '].label', shape.label);
    add('prefs.appearance.composer.shape[' + id + '].detail', shape.description);
  }
}

const displayFields = new Set([
  'title', 'subtitle', 'head', 'heading', 'subheading', 'label', 'aria', 'aria-label', 'lead',
  'text', 't', 'hint', 'detail', 'empty', 'placeholder', 'description', 'warning', 'disabled',
  'prompt', 'message', 'footer', 'sideLabel', 'tag', 'summary', 'noun', 'tip', 'note',
  'about', 'before', 'now', 'why', 'disabledReason', 'emptyText', 'caption', 'tooltip', 'warningText',
]);

function templates(node) {
  let texts = [node.quasis[0].value.cooked];
  for (const [index, expression] of node.expressions.entries()) {
    const next = node.quasis[index + 1].value.cooked;
    const variants = expression.type === 'ConditionalExpression' &&
      expression.consequent.type === 'StringLiteral' && expression.alternate.type === 'StringLiteral'
      ? [expression.consequent.value, expression.alternate.value] : ['${value}'];
    texts = texts.flatMap(text => variants.map(part => text + part + next));
  }
  return texts;
}

function literals(node, emit) {
  if (!node) return;
  switch (node.type) {
    case 'StringLiteral':
    case 'JSXText':
      emit(node.value);
      break;
    case 'TemplateLiteral':
      for (const text of templates(node)) emit(text);
      break;
    case 'JSXExpressionContainer':
    case 'TSAsExpression':
      literals(node.expression, emit);
      break;
    case 'ArrowFunctionExpression':
      literals(node.body, emit);
      break;
    case 'ConditionalExpression':
      literals(node.consequent, emit);
      literals(node.alternate, emit);
      break;
    case 'LogicalExpression':
      literals(node.right, emit);
      break;
  }
}

export async function collectViews(load, add, root) {
  const { parse } = load('node_modules/@babel/parser');
  const { traverseFast } = load('node_modules/@babel/types');
  const sourceDir = path.join(root, 'packages/coding-agent/src');
  const files = new Bun.Glob('ui/**/*.{ts,tsx}');
  const painters = '../../tui/src/term/painters/';
  const bundled = new Bun.Glob('extensibility/custom-commands/bundled/*/{command,index}.ts');
  const sources = [...files.scanSync({ cwd: sourceDir }), ...bundled.scanSync({ cwd: sourceDir }),
    'modes/default-changes.ts', 'live/devices.ts', 'modes/view-model/prompt/composer-hints.ts',
    'modes/controllers/selector-controller.ts',
    ...Array.from(new Bun.Glob('*.ts').scanSync({ cwd: path.join(sourceDir, painters) }), file => painters + file)];
  for (const source of sources) {
    const file = source.replaceAll('\\', '/');
    const settings = file.startsWith('ui/overlays/settings/');
    const content = await Bun.file(path.join(sourceDir, file)).text();
    const ast = parse(content, { sourceType: 'module', plugins: file.endsWith('tsx') ? ['typescript', 'jsx'] : ['typescript'] });
    traverseFast(ast, node => {
      const field = node.type === 'JSXAttribute' ? node.name.name : node.type === 'ObjectProperty' ? node.key.name ?? node.key.value : undefined;
      if (file.startsWith('extensibility/')) {
        if (node.type === 'ClassProperty' && node.key.name === 'description') {
          literals(node.value, text => add(file + ':description', text + ' (bundled)'));
        }
        if (field === 'description') literals(node.value, text => add(file + ':option', text));
        return;
      }
      const collect = (name, value) => literals(value, text => {
        if (/[a-z]/i.test(text.replaceAll('${value}', ''))) add(file + ':' + name, text.trim());
      });
      if (displayFields.has(field) || (file.startsWith('ui/setup/') && field === 'step')) collect(field, node.value);
      if (node.type === 'JSXText') collect('children', node);
      if (node.type === 'JSXElement') {
        for (const child of node.children) if (child.type === 'JSXExpressionContainer') collect('children', child);
      }
      if (node.type === 'NewExpression' && settings && node.callee.name === 'Error') collect('error', node.arguments[0]);
      if (file.startsWith(painters) && node.type === 'LogicalExpression' && node.operator === '??' &&
          displayFields.has(node.left.property?.name)) collect(node.left.property.name, node.right);
      if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
        const name = node.callee.property.name;
        if (name === 'fg' || name === 'style') collect(name, node.arguments[1]);
        if (settings && name === 'set' && node.callee.object.name === 'error') collect('error', node.arguments[0]);
      }
    });
  }
}
