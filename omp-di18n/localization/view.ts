import {
	isChromeRole,
	isContentRole,
	isSafeNoticeMessage,
	isViewRoleSkipped,
	getKindFields,
	getTermFields,
} from "./surface-policy.ts";

export type MissRenderer = "legacy" | "painter" | "term" | "view";
export interface TranslationSite {
	role: string;
	kind: string;
	path: string;
	renderer: MissRenderer;
	exact?: boolean;
}
export type Translator = (text: string, site?: TranslationSite) => string;
type ViewProps = Record<string, any>;

const NATIVE_CHOICE_LABELS: Record<string, Record<string, string>> = {
	"tui.hyperlinks": { off: "关闭", auto: "自动", always: "始终" },
	"ttsr.contextMode": { discard: "丢弃", keep: "保留" },
	"ttsr.interruptMode": { always: "始终", "prose-only": "仅回复内容", "tool-only": "仅工具调用", never: "从不" },
	"ttsr.repeatMode": { once: "仅一次", "after-gap": "间隔后再次触发" },
	steeringMode: { all: "全部", "one-at-a-time": "逐条处理" },
	followUpMode: { all: "全部", "one-at-a-time": "逐条处理" },
	interruptMode: { immediate: "立即", wait: "等待" },
	doubleEscapeAction: { rewind: "回退对话", tree: "会话树", none: "不操作" },
	treeFilterMode: { default: "默认", "no-tools": "隐藏工具", "user-only": "仅用户消息", "labeled-only": "仅带标签", all: "全部" },
	"completion.notify": { on: "开启", off: "关闭" },
	"error.notify": { on: "开启", off: "关闭" },
	"ask.notify": { on: "开启", off: "关闭" },
	"pty.notify": { on: "开启", off: "关闭" },
	defaultThinkingLevel: { auto: "自动", low: "低", high: "高", max: "最大" },
	"shellMinimizer.sourceOutlineLevel": { default: "默认", aggressive: "加强" },
	"python.kernelMode": { session: "每个会话", "per-call": "每次调用" },
	"bash.direnv": { auto: "自动", off: "关闭" },
	"task.maxEffort": { min: "极低", low: "低", medium: "中", high: "高", xhigh: "特高", max: "最大" },
	"prewalk.auto": { Escalate: "先升级模型" },
	"providers.cacheWarmingStrategy": { "Keep Alive": "只续期" },
	"worktree.onExit": { "Force Remove": "强制移除" },
	"todo.midRunNudges": { Capped: "限制次数", Backoff: "逐步延长间隔" },
	"computer.takeover": { Fallback: "后台失败时接管", Foreground: "前台优先接管", Always: "始终接管" },
	"tools.commandDocs": { "All Commands": "所有命令" },
};

export function translateNativePrefs(node: any, translate: (text: string, path?: string) => string, rootPath = "p"): any {
	if (!node || node.k !== "prefs" || !node.p || typeof node.p !== "object") return node;
	const pathAt = (suffix: string) => `${rootPath}.${suffix}`;
	const text = (value: unknown, suffix: string) => typeof value === "string" ? translate(value, pathAt(suffix)) : value;
	const hint = (value: unknown, suffix: string) => {
		if (typeof value !== "string") return value;
		const translated = translate(value, pathAt(suffix));
		if (translated !== value) return translated;
		const fallback = /^(.*?) Unset, it falls back to \$([A-Za-z_][A-Za-z0-9_]*)\.$/s.exec(value);
		if (fallback) return `${translate(fallback[1]!, pathAt(`${suffix}.fallback`))}未设置此项时，使用环境变量 $${fallback[2]}。`;
		const override = /^(.*?) \$([A-Za-z_][A-Za-z0-9_]*) overrides this setting while it is set\.$/s.exec(value);
		if (override) return `${translate(override[1]!, pathAt(`${suffix}.override`))}设置了 $${override[2]} 时，该环境变量会覆盖此设置。`;
		return value;
	};
	const p = node.p;
	const pages = Array.isArray(p.pages) ? p.pages.map((page: any) => page && typeof page === "object" ? {
		...page, label: text(page.label, `pages.${page.id ?? ""}.label`), group: text(page.group, `pages.${page.id ?? ""}.group`),
		...(Object.hasOwn(page, "disabled") ? { disabled: text(page.disabled, `pages.${page.id ?? ""}.disabled`) } : {}),
	} : page) : p.pages;
	const localizedDisplays = new Map<string, { source: string; translated: string }>();
	const localizedHints = new Map<string, string>();
	const sections = Array.isArray(p.sections) ? p.sections.map((section: any) => {
		if (!section || typeof section !== "object") return section;
		const installed = section.id === "installed" && p.page === "plugins";
		const plugin = section.id === "plugin" && p.page === "plugins";
		const rows = Array.isArray(section.rows) ? section.rows.map((row: any) => {
			if (!row || typeof row !== "object") return row;
			const rowPath = `sections.${section.id ?? ""}.rows.${row.id ?? ""}`;
			if (installed) {
				const statusHint = typeof row.hint === "string"
					? row.hint.replace(/^(Enabled|Disabled)(?= · )/, (status: string) => text(status, `${rowPath}.hint`))
					: row.hint;
				return { ...row, hint: statusHint, control: { ...row.control, label: text(row.control?.label, `${rowPath}.control.label`) } };
			}
			if (plugin && row.id !== "__enabled__") return row;
			let control = row.control;
			const theme = row.id === "theme.dark" || row.id === "theme.light";
			const device = row.id === "live.inputDevice" || row.id === "live.outputDevice";
			const external = (value: unknown) => theme || (device && value !== "") || (row.id === "todo.backend" && value !== "native");
			if (control && typeof control === "object" && Array.isArray(control.options) && !theme) {
				const choiceNames = typeof row.id === "string" ? NATIVE_CHOICE_LABELS[row.id] : undefined;
				control = { ...control, options: control.options.map((option: any, index: number) => option && typeof option === "object" && !external(option.value) ? {
					...option,
					label: typeof option.label === "string" && choiceNames?.[option.label] !== undefined ? choiceNames[option.label] : text(option.label, `${rowPath}.control.options[${index}].label`),
					detail: text(option.detail, `${rowPath}.control.options[${index}].detail`),
				} : option) };
			}
			let defaultLabel = row.defaultLabel;
			if (row.id === "providers.maxInFlightRequests" && defaultLabel === "[object Object]") defaultLabel = "Unlimited";
			if (typeof defaultLabel === "string" && !theme && control?.k !== "text") {
				const separator = control?.ordered ? " → " : ", ";
				const parts = control?.k === "multi" ? defaultLabel.split(separator) : [defaultLabel];
				defaultLabel = parts.map((part: string) => {
					const index = row.control?.options?.findIndex((option: { label: string }) => option.label === part) ?? -1;
					if (index >= 0) return control.options[index].label;
					return device || row.id === "todo.backend" ? part : text(part, `${rowPath}.defaultLabel`);
				}).join(separator);
			}
			if (control?.k === "choice" && typeof row.id === "string" && Array.isArray(row.control.options) && Array.isArray(control.options)) {
				const value = String(control.value ?? "");
				const source = row.control.options.find((option: any) => option && typeof option === "object" && String(option.value) === value);
				const translated = control.options.find((option: any) => option && typeof option === "object" && String(option.value) === value);
				if (source && typeof source.label === "string" && translated && typeof translated.label === "string") localizedDisplays.set(row.id, { source: value, translated: translated.label });
			}
			if (control?.k === "switch" && typeof row.id === "string" && typeof row.control.on === "boolean") localizedDisplays.set(row.id, { source: String(row.control.on), translated: control.on ? "开启" : "关闭" });
			if (control?.k === "multi" && typeof row.id === "string" && Array.isArray(control.values) && Array.isArray(control.options)) {
				const sourceLabels = control.values.flatMap((value: unknown) => { const option = row.control.options.find((candidate: any) => candidate && typeof candidate === "object" && candidate.value === value); return option && typeof option.label === "string" ? [option.label] : []; });
				const translatedLabels = control.values.flatMap((value: unknown) => { const option = control.options.find((candidate: any) => candidate && typeof candidate === "object" && candidate.value === value); return option && typeof option.label === "string" ? [option.label] : []; });
				const separator = control.ordered === true ? " → " : ", ";
				if (sourceLabels.length > 0) localizedDisplays.set(row.id, { source: sourceLabels.join(separator), translated: translatedLabels.join(separator) });
				else {
					const source = control.ordered ? "default" : "none";
					localizedDisplays.set(row.id, { source, translated: translate(source, pathAt(`${rowPath}.empty`)) });
				}
			}
			if (control?.k === "number" && control.labels && typeof control.labels === "object" && !Array.isArray(control.labels)) {
				control = { ...control, labels: Object.fromEntries(Object.entries(control.labels).map(([value, label]) => [value, text(label, `${rowPath}.control.labels.${value}`)])) };
				if (typeof row.id === "string") { const value = String(control.value ?? ""); const translated = control.labels[value]; if (typeof translated === "string") localizedDisplays.set(row.id, { source: value, translated }); }
			}
			if (control?.k === "action" && typeof control.label === "string") { control = { ...control, label: text(control.label, `${rowPath}.control.label`) }; if (typeof row.id === "string" && typeof row.control.label === "string") localizedDisplays.set(row.id, { source: row.control.label, translated: control.label }); }
			if (control?.k === "text" && typeof control.placeholder === "string") control = { ...control, placeholder: text(control.placeholder, `${rowPath}.control.placeholder`) };
			if (row.id === "providers.maxInFlightRequests" && p.term?.values?.[row.id] === "Unlimited") {
				localizedDisplays.set(row.id, { source: "Unlimited", translated: translate("Unlimited", pathAt(`${rowPath}.empty`)) });
			}
			const rowHint = hint(row.hint, `${rowPath}.hint`);
			const override = p.term?.hints?.[row.id];
			if (typeof override === "string" && override.replace(/\s+/g, " ").trim() === row.hint && typeof rowHint === "string" && rowHint !== row.hint) {
				localizedHints.set(row.id, rowHint);
			}
			return { ...row, label: text(row.label, `${rowPath}.label`), hint: rowHint, warning: text(row.warning, `${rowPath}.warning`), defaultLabel, ...(Object.hasOwn(row, "disabled") ? { disabled: text(row.disabled, `${rowPath}.disabled`) } : {}), control };
		}) : section.rows;
		return { ...section, title: plugin ? section.title : text(section.title, `sections.${section.id ?? ""}.title`), rows };
	}) : p.sections;
	let term = p.term;
	if (localizedHints.size) term = { ...term, hints: { ...term.hints, ...Object.fromEntries(localizedHints) } };
	if (typeof term?.error === "string" && /^Invalid (array|record) JSON for [\w.-]+$/.test(term.error)) {
		term = { ...term, error: text(term.error, "term.error") };
	}
	if (term && typeof term === "object" && term.values && typeof term.values === "object" && !Array.isArray(term.values) && localizedDisplays.size > 0) {
		let values: Record<string, unknown> | undefined;
		for (const [id, display] of Object.entries(term.values)) { const localized = localizedDisplays.get(id); if (!localized || display !== localized.source || display === localized.translated) continue; values ??= { ...term.values }; values[id] = localized.translated; }
		if (values) term = { ...term, values };
	}
	const pluginDescription = p.page === "plugins" && sections?.[0]?.id === "plugin" &&
		p.lead !== "Turn the plugin and its features on and off, and change its settings.";
	const lead = pluginDescription ? p.lead : text(p.lead, "lead");
	return { ...node, p: { ...p, title: text(p.title, "title"), lead, pages, sections, ...(term !== p.term ? { term } : {}) } };
}

export function viewRole(props: ViewProps): string { return props.role ?? props.term?.role ?? ""; }
export function mapChanged(items: any[], map: (item: any, index: number) => any): any[] {
	let changed: any[] | undefined;
	for (const [index, item] of items.entries()) { const next = map(item, index); if (next !== item) (changed ??= items.slice())[index] = next; }
	return changed ?? items;
}
function translateDisplay(value: any, translate: Translator, site: TranslationSite): any {
	if (typeof value === "string") return translate(value, site);
	if (!Array.isArray(value)) return value;
	return mapChanged(value, (part, index) => { const partSite = { ...site, path: `${site.path}[${index}]` }; if (typeof part === "string") return translate(part, partSite); if (typeof part?.t !== "string") return part; const text = translate(part.t, partSite); return text === part.t ? part : { ...part, t: text }; });
}
export function translateDisplayParts(value: any, translate: Translator, site: TranslationSite): any {
	if (typeof value === "string") return translate(value, site);
	if (!Array.isArray(value) || !value.some(part => typeof part?.href === "string")) return translateDisplay(value, translate, site);
	let changed = false;
	const localized = mapChanged(value, (part, index) => { if (typeof part?.t !== "string" || typeof part?.href === "string") return part; const text = translate(part.t, { ...site, path: `${site.path}[${index}]` }); if (text === part.t) return part; changed = true; return { ...part, t: text }; });
	if (changed) return localized;
	const source = value.map(part => part.t).join(""); const translated = translate(source, { ...site, path: `${site.path}.joined` }); if (translated === source) return value;
	const links = value.filter(part => typeof part?.href === "string"); const spans: any[] = []; const preserved = new Set<any>(); let cursor = 0;
	for (const link of links) { const at = translated.indexOf(link.t, cursor); if (at < 0) continue; if (at > cursor) spans.push({ t: translated.slice(cursor, at) }); spans.push({ ...link, t: translated.slice(at, at + link.t.length) }); preserved.add(link); cursor = at + link.t.length; }
	if (cursor < translated.length) spans.push({ t: translated.slice(cursor) });
	for (const link of links) if (!preserved.has(link)) { if (spans.length > 0 && !spans.at(-1).t.endsWith(" ")) spans.push({ t: " " }); spans.push(link); }
	return spans;
}
function rewritePath(value: any, segments: readonly string[], at: number, translate: Translator, site: TranslationSite): any {
	const segment = segments[at]!;
	if (segment === "*") { if (!Array.isArray(value)) return value; return mapChanged(value, (item, index) => rewritePath(item, segments, at + 1, translate, { ...site, path: `${site.path}[${index}]` })); }
	if (value === null || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, segment)) return value;
	const child = value[segment]; const childSite = { ...site, path: `${site.path}.${segment}` };
	const next = at === segments.length - 1 ? translateDisplay(child, translate, childSite) : rewritePath(child, segments, at + 1, translate, childSite);
	return next === child ? value : { ...value, [segment]: next };
}
function applyTextPaths(props: ViewProps, paths: readonly (readonly string[])[], translate: Translator, site: TranslationSite): ViewProps {
	let result = props; for (const path of paths) { const next = rewritePath(result, path, 0, translate, site); if (next !== result) result = next; } return result;
}
function translateViewFields(kind: string, props: ViewProps, translate: Translator, site: TranslationSite): ViewProps {
	let result = applyTextPaths(props, [["title"], ["aria"]], translate, site);
	const paths = kind === "text" && site.role === "omp.picker.title" ? undefined : getKindFields(kind);
	if (paths) result = applyTextPaths(result, paths, translate, site);
	const welcomeTip = kind === "card" && /^omp\.welcome(?:\.|$)/.test(site.role);
	const termFields = welcomeTip ? getTermFields().filter(path => path.join(".") !== "term.tip") : getTermFields();
	result = applyTextPaths(result, termFields, translate, { ...site, renderer: "term" });
	if (welcomeTip && result.term?.tip !== undefined) { const tip = translateDisplayParts(result.term.tip, translate, { ...site, renderer: "term", path: "p.term.tip" }); if (tip !== result.term.tip) result = { ...result, term: { ...result.term, tip } }; }
	return result;
}
function translateSettingsProps(kind: string, props: ViewProps, translate: Translator, site: TranslationSite): ViewProps {
	if (kind !== "prefs") return props;
	const prefs = translateNativePrefs({ k: "prefs", p: props }, (text, path) => translate(text, { ...site, path: path ?? `${site.path}.p` })).p as ViewProps;
	const term = applyTextPaths({ term: prefs.term }, getTermFields(), translate, { ...site, renderer: "term" }).term;
	return term === prefs.term ? prefs : { ...prefs, term };
}

function translateHotkeys(props: ViewProps, translate: Translator, site: TranslationSite): ViewProps {
	if (site.kind === "table" && site.role === "omp.hotkeys.table" && Array.isArray(props.rows)) {
		const table = translateViewFields("table", props, translate, site);
		const rows = mapChanged(props.rows, (row, index) => {
			let cells = row.cells;
			for (const column of ["action", "keys"]) {
				if (!Array.isArray(cells?.[column])) continue;
				const spans = mapChanged(cells[column], span => {
					if (typeof span?.t !== "string" || span.s === "code" || span.s === "key") return span;
					const text = translate(span.t, { ...site, path: `p.rows[${index}].cells.${column}` });
					return text === span.t ? span : { ...span, t: text };
				});
				if (spans !== cells[column]) cells = { ...cells, [column]: spans };
			}
			return cells === row.cells ? row : { ...row, cells };
		});
		return rows === props.rows ? table : { ...table, rows };
	}
	const local = (text: string) => translate(text, { ...site, path: "p.text" });
	const text = props.text.split("\n").map((line: string) => {
		const heading = /^\*\*(.+)\*\*$/.exec(line);
		if (heading) return `**${local(heading[1]!)}**`;
		const columns = /^\| (.+?) \| (.+?) \|$/.exec(line);
		if (!columns) return line;
		const keys = columns[1]!.split(/(`[^`]+`)/).map(part => {
			if (part === "`Disabled`") return "`" + local("Disabled") + "`";
			return part.startsWith("`") || !part.trim() ? part : local(part);
		}).join("");
		return `| ${keys} | ${local(columns[2]!)} |`;
	}).join("\n");
	return text === props.text ? props : { ...props, text };
}

function translatePluginPanel(props: ViewProps, translate: Translator): ViewProps {
	const blocks = props.term?.blocks;
	if (!Array.isArray(blocks) || !blocks.length) return props;
	const detail = blocks.some(block => block.k === "settings" || block.k === "node");
	if (!detail && props.head !== "Plugins") return props;
	const site: TranslationSite = { role: "omp.prefs", kind: "card", path: "p", renderer: "term" };
	const head = detail ? props.head : translateDisplay(props.head, translate, { ...site, path: "p.head" });
	const localized = mapChanged(blocks, (block, index) => {
		const path = `p.term.blocks[${index}]`;
		if (block.k === "text" && (!detail || index === blocks.length - 1)) {
			return applyTextPaths(block, [["spans"]], translate, { ...site, path });
		}
		if (block.k !== "settings") return block;
		const rows = mapChanged(block.rows, row => {
			if (row.id !== "__enabled__") return row;
			const toggle = { ...site, path: path + ".rows.__enabled__" };
			const localized = applyTextPaths(row, [["label"], ["description"]], translate, toggle);
			if (row.value !== "true" && row.value !== "false") return localized;
			const label = row.value === "true" ? "On" : "Off";
			const value = translate(label, { ...toggle, path: toggle.path + ".value" });
			return value === label ? localized : { ...localized, value };
		});
		return rows === block.rows ? block : { ...block, rows };
	});
	return head === props.head && localized === blocks ? props : { ...props, head, term: { ...props.term, blocks: localized } };
}

export function translateViewProps(kind: string, props: ViewProps, chrome: boolean, slash: boolean, translate: Translator, hotkeys = false, renderer: MissRenderer = "view", scope = ""): ViewProps {
	const role = viewRole(props);
	if (role === "omp.overlay.plugin-settings" && kind === "card") return translatePluginPanel(props, translate);
	if (isContentRole(role) || isViewRoleSkipped(role)) return props;
	const site: TranslationSite = { role, kind, path: "p", renderer };
	if (/^omp\.notice(?:\.|$)/.test(role)) {
		const line = props.term?.line; const box = props.term?.box; let result = props;
		if (line && (line.label === "Warning" || line.label === "Error")) { const label = translate(line.label, { ...site, path: "p.term.line.label", renderer: "term" }); if (label !== line.label) result = { ...result, term: { ...result.term, line: { ...line, label } } }; }
		if (line && typeof line.message === "string" && isSafeNoticeMessage(line.message)) { const message = translate(line.message, { ...site, path: "p.term.line.message", renderer: "term" }); if (message !== line.message) { const current = result.term.line; result = { ...result, term: { ...result.term, line: { ...current, message } } }; } }
		if (box && (box.header === "Warning" || box.header === "Error")) { const header = translate(box.header, { ...site, path: "p.term.box.header", renderer: "term" }); if (header !== box.header) result = { ...result, term: { ...result.term, box: { ...box, header } } }; }
		return result;
	}
	if ((hotkeys && kind === "md" && typeof props.text === "string") || (role === "omp.hotkeys.table" && kind === "table" && Array.isArray(props.rows))) {
		return translateHotkeys(props, translate, site);
	}
	if (role === "omp.setup.sign-in") {
		return applyTextPaths(props, [["term", "lines", "*", "text"]], translate, { ...site, renderer: "term" });
	}
	if (role === "omp.setup.sheet" && kind === "picker" && props.term?.look === "omp.oauth" && Array.isArray(props.items)) {
		const sheet = translateViewFields(kind, props, translate, site);
		const items = mapChanged(props.items, (item, index) => {
			const location = { ...site, path: `p.items[${index}]` };
			const caption = typeof item.label === "string" && (item.id.startsWith("group:") || /\(|API key|Sign in/i.test(item.label));
			const fields = caption ? [["label"], ["disabled"]] : [["disabled"]];
			const provider = applyTextPaths(item, fields, translate, { ...location, exact: true });
			return applyTextPaths(provider, [["detail"]], translate, location);
		});
		return items === props.items ? sheet : { ...sheet, items };
	}
	if (!role && scope === "omp.composer.line" && kind === "editor") {
		const scoped = { ...site, role: scope };
		const result = props.placeholder === "What are we cooking?" ? applyTextPaths(props, [["placeholder"]], translate, scoped) : props;
		const hint = props.term?.placeholder;
		if (!Array.isArray(hint) || hint[0]?.s !== "accent" || hint[2]?.s !== "dim em") return result;
		const label = hint[2].t;
		if (typeof label !== "string") return result;
		const translated = translate(label, { ...scoped, renderer: "term", path: "p.term.placeholder[2]" });
		if (translated === label) return result;
		const spans = hint.slice();
		spans[2] = { ...hint[2], t: translated };
		return { ...result, term: { ...result.term, placeholder: spans } };
	}
	if (!role && scope && scope !== "omp.composer.line" && (kind === "text" || kind === "item" || kind === "list" || kind === "spinner")) {
		const scoped = { ...site, role: scope };
		if (scope === "omp.setup.theme" && kind === "item" && (!props.detail || props.detail[0]?.t === "current")) {
			return applyTextPaths(props, [["detail"]], translate, scoped);
		}
		if (scope === "omp.prefs.editor" && kind === "item") {
			const clear = props.label?.[0]?.t === "Clear all limits" && /^(Remove every limit|Make every provider)/.test(props.detail?.[0]?.t);
			return applyTextPaths(props, clear ? [["label"], ["detail"]] : [["detail"]], translate, scoped);
		}
		if (scope === "omp.setup.composer" && kind === "item") {
			return translateViewFields(kind, props, (value, location) => value.replace(/^(\d+ )?(.+)$/, (_match, prefix, rest) => (prefix ?? "") + translate(rest, location)), scoped);
		}
		return translateViewFields(kind, props, translate, scoped);
	}
	if (kind === "prefs") return translateSettingsProps(kind, props, translate, site);
	if (slash && kind === "item") {
		const command = { ...site, role: "omp.autocomplete" };
		const native = applyTextPaths(props, [["detail"]], translate, command);
		const item = applyTextPaths(native, [["term", "detail"]], translate, { ...command, renderer: "term" });
		const state = props.value?.length === 1 ? props.value[0]?.t : undefined;
		const detail = item.term?.detail;
		if (typeof state !== "string" || typeof detail !== "string" || detail === props.term.detail || !props.term.detail.endsWith(": " + state)) return item;
		const separator = detail.search(/[:：]/);
		const value = separator > 0 ? detail.slice(separator + 1).trim() : state;
		return !value || value === state ? item : { ...item, value: [{ ...props.value[0], t: value }] };
	}
	if (kind === "item" && role !== "omp.approval.choice") return props;
	if (kind !== "tool" && !chrome && !isChromeRole(role)) return props;
	return translateViewFields(kind, props, translate, site);
}
