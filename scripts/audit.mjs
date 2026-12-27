import * as path from 'node:path';
import { readDictionary, templateKey } from '../omp-di18n/localization/dictionary.ts';
import { isChromeRole, isViewRoleSkipped } from '../omp-di18n/localization/surface-policy.ts';
import { collectSettings, collectViews, settingsEntries } from './collect.mjs';
import { collectMenuCopy } from './menu-copy.mjs';
import { verifyPrefs } from './verify-prefs.mjs';

const baseline = path.join(import.meta.dir, '../coverage/omp.json');
const dictionary = path.join(import.meta.dir, '../omp-di18n/omp-di18n.zh-CN.json');
const exemptions = path.join(import.meta.dir, '../coverage/keep.json');
const measurement = /^\d+(?:\.\d+)?(?:%|×| [KMG]B)?$/;
const preserved = (text, keep) => measurement.test(text) || Object.hasOwn(keep, text);
const placeholders = text => text.match(/\$\{[^}]*\}/g) ?? [];

export async function readInputs() {
  const loaded = await readDictionary(dictionary);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
  return { snapshot: loaded.snapshot, keep: await Bun.file(exemptions).json() };
}

function fill(text) {
  let index = 0;
  return text.replace(/\$\{[^}]*\}/g, () => '⟦' + ++index + '⟧');
}

export function inspect(rows, snapshot, keep) {
  const failures = [];
  const templates = new Map();
  const counts = { fixedOrSample: 0, templates: 0, kept: 0, restrictedTemplates: 0 };
  if (!rows.length) failures.push('文案清单为空');
  for (const key of snapshot.keys) {
    const target = snapshot.get(key);
    if (!Bun.deepEquals(placeholders(key), placeholders(target))) failures.push('占位符不一致：' + key);
    if (!key.includes('${')) continue;
    const { pattern, roles } = templateKey(key);
    const normalized = pattern.replace(/\$\{[^}]*\}/g, '${value}');
    if (!templates.has(normalized) || roles) templates.set(normalized, { roles: roles ?? [''], target });
  }
  const known = new Set();
  for (const [text, ...sources] of rows) {
    const report = reason => failures.push(reason + '：' + text + ' ← ' + sources.join(', '));
    if (known.has(text) || !sources.length) report('清单重复或缺少来源');
    known.add(text);
    if (preserved(text, keep)) {
      if (!measurement.test(text) && !keep[text]?.trim()) report('原样保留缺少理由');
      counts.kept++;
    } else if (text.includes('${value}')) {
      const template = templates.get(text);
      if (!template || !/\p{Script=Han}/u.test(template.target)) report('缺少模板');
      else {
        if (template.roles.every(role => role && (!isChromeRole(role) || isViewRoleSkipped(role)))) counts.restrictedTemplates++;
        for (const role of template.roles) {
          const actual = snapshot.translate(fill(text), role);
          if (actual !== fill(template.target)) report('模板未命中或被截获 ' + role + ' → ' + actual);
        }
      }
      counts.templates++;
    } else {
      const sample = sources.every(source => /^(commands\.[^.]+\.(live\.|description$)|welcome\.tip\.|(?:prefs|registry)\..+\.description\.)/.test(source));
      const result = sample ? snapshot.translate(text) : snapshot.get(text);
      if (!result || result === text || !/\p{Script=Han}/u.test(result)) report('缺少译文');
      counts.fixedOrSample++;
    }
  }
  for (const text of Object.keys(keep)) if (!known.has(text)) failures.push('过期的保留项：' + text);
  return { failures, counts };
}

export function changes(previous, current) {
  const before = new Map(previous.rows.map(([text, ...sources]) => [text, sources]));
  const diff = [];
  for (const [text, ...sources] of current.rows) {
    const old = before.get(text);
    if (!old) diff.push('+ ' + text + ' ← ' + sources.join(', '));
    else {
      const removed = old.filter(source => !sources.includes(source)).map(source => '- ' + source);
      const added = sources.filter(source => !old.includes(source)).map(source => '+ ' + source);
      if (removed.length || added.length) diff.push('~ ' + text + '：' + [...removed, ...added].join('，'));
    }
    before.delete(text);
  }
  for (const [text, sources] of before) diff.push('- ' + text + ' ← ' + sources.join(', '));
  return diff;
}

async function collect(load, root) {
  const { version } = await Bun.file(path.join(root, 'packages/coding-agent/package.json')).json();
  const { commit } = await load('packages/natives/native/vcs.js').requireGit(root).head();
  const records = new Map();
  const add = (source, text) => {
    if (!source || typeof text !== 'string' || !text.trim()) throw new Error('无效文案：' + source);
    if (!records.has(text)) records.set(text, new Set());
    records.get(text).add(source);
  };
  const entries = settingsEntries(load);
  collectSettings(load, entries, add);
  await collectViews(load, add, root);
  const verifyMenus = await collectMenuCopy(load, add, root);
  const rows = [...records.keys()].sort().map(text => [text, ...[...records.get(text)].sort()]);
  return { current: { version, commit, rows }, entries, verifyMenus };
}

async function main(args) {
  const write = args.includes('--write');
  const roots = args.filter(arg => arg !== '--write');
  if (roots.length > 1 || roots[0]?.startsWith('-') || (write && !roots.length)) {
    throw new Error('bun run audit [OMP_ROOT [--write]]');
  }
  const root = roots[0] && path.resolve(roots[0]);
  const load = relative => require(path.join(root, relative));
  const { snapshot, keep } = await readInputs();
  const previous = await Bun.file(baseline).json().catch(error => {
    if (write && error.code === 'ENOENT') return { rows: [] };
    throw error;
  });
  const { current, entries, verifyMenus } = root ? await collect(load, root) : { current: previous };
  const { version, commit, rows } = current;
  const { failures, counts } = inspect(rows, snapshot, keep);
  console.log('OMP ' + version + ' @ ' + commit.slice(0, 12) + ' 词典与文案清单', { texts: rows.length, ...counts });
  for (const failure of failures) console.error(failure);
  if (root) {
    const diff = changes(previous, current);
    if (previous.commit && diff.length) {
      console.log('与基线不同：' + diff.length + ' 项');
      for (const line of diff) console.log(line);
      if (!write) {
        console.error('请核对差异后用 --write 更新清单');
        process.exitCode = 1;
      }
    }
    const stats = await verifyPrefs(load, snapshot, entries, text => preserved(text, keep));
    const menus = await verifyMenus(snapshot);
    console.log('界面实测：设置及插件页、命令补全、快捷键、欢迎提示、登录失败与成功', { ...stats, ...menus });
  }
  if (failures.length) process.exitCode = 1;
  else if (write) {
    const lines = rows.map(row => '    ' + JSON.stringify(row));
    await Bun.write(baseline, '{\n  "version": ' + JSON.stringify(version) + ',\n  "commit": ' + JSON.stringify(commit) +
      ',\n  "rows": [\n' + lines.join(',\n') + '\n  ]\n}\n');
  }
}

if (import.meta.main) await main(Bun.argv.slice(2));
