/**
 * omp-di18n — runtime zh-CN localization for the omp TUI.
 *
 * OMP 19 shares one reactive UI tree between Tern and terminal rendering.
 * Localize its display props, keeping the original nodes, values and handlers.
 *
 * Missing fixed UI copy is recorded in the OMP agent directory — add translations
 * to the dictionary and run `/di18n reload`.
 */

import * as path from "node:path";
import { DictionaryStore } from "./localization/dictionary.ts";
import { MissJournal, RuntimeStateStore, resolveRuntimeStatePaths } from "./localization/runtime-state.ts";
import {
	type TranslationSite,
	type Translator,
	mapChanged,
	translateDisplayParts,
	translateNativePrefs,
	translateViewProps,
	viewRole,
} from "./localization/view.ts";
import { type PainterBlock, translatePainterBlock as paintLabels } from "./localization/painter.ts";
import { isChromeRole, isContentRole, isSafeFormSlot, resolveSurfacePolicy } from "./localization/surface-policy.ts";

export { translateNativePrefs, translateViewProps };

const DICT_PATH = path.join(import.meta.dir, "omp-di18n.zh-CN.json");
const UNKNOWN_TELEMETRY_RE = /\b\d+(?:\.\d+)?[KMGTP]?\/\?/i;

const g = globalThis as any;
const STATE_KEY = "__omp_di18n_state__";

interface MissRecord extends TranslationSite {
	text: string;
}

interface Di18nState {
	enabled: boolean;
	dictionary: DictionaryStore;
	misses: MissJournal | null;
	runtimeStore: RuntimeStateStore | null;
	stats: { translated: number; missed: number };
	installed: boolean;
	invalidateViews?: () => void;
}

function getState(): Di18nState {
	if (!g[STATE_KEY]) {
		g[STATE_KEY] = {
			enabled: true,
			dictionary: new DictionaryStore(DICT_PATH),
			misses: null,
			runtimeStore: null,
			stats: { translated: 0, missed: 0 },
			installed: false,
		} satisfies Di18nState;
	}
	return g[STATE_KEY] as Di18nState;
}

const CJK_RE = /[　-鿿＀-￯]/;
const LATIN_RE = /[a-zA-Z]/;

/** Heuristic: does this string look like a piece of English UI chrome? */
function looksTranslatable(s: string): boolean {
	const t = s.trim();
	if (t.length < 2 || t.length > 200) return false;
	if (!LATIN_RE.test(t)) return false;
	if (CJK_RE.test(t)) return false;
	// Skip code-ish strings: paths, URLs, brace templates, snake_case ids
	if (/[`{}\\<>]/.test(t)) return false;
	if (/^(https?|ssh|git@|file):/i.test(t)) return false;
	if (/^\/?(?:[\w.-]+\/)+[\w.-]+$/.test(t)) return false; // bare path
	if (/^[a-z][a-z0-9_-]*$/.test(t)) return false; // single lowercase identifier
	return true;
}

function recordMiss(state: Di18nState, s: string, site?: TranslationSite): void {
	const t = s.trim();
	if (UNKNOWN_TELEMETRY_RE.test(t)) return;
	if (!looksTranslatable(t) || state.dictionary.snapshot.get(t) !== undefined) return;
	// Status/data strings: strip leading icons & punctuation; what remains may
	// be a lone token (model id, path, percent) or a "name v1.2.3" banner.
	const core = t.replace(/^[^＀-￯\p{L}\p{N}]+/u, "").trim();
	if (/^[\w:.\-~%/\\]+$/u.test(core)) return;
	if (/^[\w.@-]+\s+v?\d+\.\d+/i.test(core)) return;
	if (!/\s/.test(t) && /^[\w:.\-/]+$/.test(t)) return;
	const record: MissRecord = {
		text: t,
		role: site?.role ?? "",
		kind: site?.kind ?? "",
		path: site?.path ?? "",
		renderer: site?.renderer ?? "view",
	};
	if (state.misses?.record(record)) state.stats.missed++;
}

// ---------------------------------------------------------------------------
// Prototype patching
// ---------------------------------------------------------------------------

function patchMethod(proto: any, name: string, make: (orig: any) => any): boolean {
	const cur = proto?.[name];
	if (typeof cur !== "function" || cur.__ompDi18n) return false;
	const wrapped = make(cur);
	wrapped.__ompDi18n = true;
	proto[name] = wrapped;
	return true;
}

function patchGetter(proto: any, name: string, transform: (v: any) => any): boolean {
	const desc = Object.getOwnPropertyDescriptor(proto, name);
	if (!desc?.get || desc.get.__ompDi18n) return false;
	const orig = desc.get;
	const wrapped = function (this: unknown) {
		return transform(orig.call(this));
	};
	wrapped.__ompDi18n = true;
	Object.defineProperty(proto, name, { ...desc, get: wrapped });
	return true;
}

type ViewProps = Record<string, any>;
type Region = "main" | "dock" | "layer";
type ViewNode = { kind: string; props: () => ViewProps; children: () => readonly ViewNode[] };

function translateChromeText(
	state: Di18nState,
	text: string,
	site?: TranslationSite,
): string {
	const stripped = text.trim();
	if (!stripped || !LATIN_RE.test(stripped)) return text;
	const translated = site?.exact
		? state.dictionary.snapshot.get(stripped) ?? stripped
		: state.dictionary.snapshot.translate(stripped, site?.role);
	if (translated === stripped) {
		if (!site?.exact && site?.role !== "omp.setup.sign-in" && site?.role !== "omp.setup.sheet") recordMiss(state, stripped, site);
		return text;
	}
	state.stats.translated++;
	return text.replace(stripped, () => translated);
}

function translateTipText(
	state: Di18nState,
	tip: unknown,
	site: TranslationSite,
): unknown {
	if (typeof tip !== "string" && (!Array.isArray(tip) || !tip.every(part => typeof part?.t === "string"))) {
		return tip;
	}
	return translateDisplayParts(tip, (text, partSite) => translateChromeText(state, text, partSite), site);
}

/** Decorate the retained surface once, before layout. Preserve node identity and focus. */
export function localizeSurface(
	surface: Record<Region, () => readonly ViewNode[]>, state: Di18nState, revision: () => number,
	registerPainter: (kind: string, role: string) => void,
): void {
	const seen = new WeakSet<ViewNode>();
	type NodeContext = {
		chrome: boolean;
		slash: boolean;
		hotkeys: boolean;
		fieldSlots: boolean;
		listScope: string;
		contentBoundary: boolean;
	};
	const visit = (node: ViewNode, parentContext: () => NodeContext): void => {
		if (seen.has(node)) return;
		seen.add(node);
		const props = node.props;
		const children = node.children;
		let previous: ViewProps | undefined;
		let translated: ViewProps;
		let at = -1;
		let previousFlags = "";
		node.props = () => {
			const source = props();
			if (node.kind === "prefs" && source.page === "plugins" && source.term?.body) visit(source.term.body, ownContext);
			const role = viewRole(source);
			const parent = parentContext();
			registerPainter(node.kind, role);
			const content = isContentRole(role);
			const inherited = parent.chrome && (role === "" || resolveSurfacePolicy(role).inheritsChrome);
			const fieldSlot =
				role === "" &&
				parent.fieldSlots &&
				isSafeFormSlot(String(source.term?.slot ?? ""));
			const chrome = content ? false : isChromeRole(role) || inherited || fieldSlot;
			const slash =
				parent.slash || (role === "omp.autocomplete" && source.term?.descriptionRows !== undefined);
			const hotkeys =
				parent.hotkeys ||
				(role === "omp.report" && source.term?.title === "Keyboard Shortcuts") ||
				role === "omp.overlay.hotkeys";
			const flags = `${chrome ? 1 : 0}${slash ? 1 : 0}${hotkeys ? 1 : 0}${parent.listScope}`;
			const current = revision();
			if (source !== previous || flags !== previousFlags || current !== at) {
				previous = source;
				previousFlags = flags;
				at = current;
				translated = state.enabled
					? translateViewProps(
							node.kind,
							source,
							chrome,
							slash,
							(value, site) => translateChromeText(state, value, site),
							hotkeys,
							"view",
							parent.listScope,
						)
					: source;
			}
			return translated;
		};
		const ownContext = (): NodeContext => {
			const source = props();
			const role = viewRole(source);
			const parent = parentContext();
			const content = isContentRole(role);
			const contentBoundary = parent.contentBoundary || content;
			const inherited = parent.chrome && (role === "" || resolveSurfacePolicy(role).inheritsChrome);
			const fieldSlot =
				role === "" &&
				parent.fieldSlots &&
				isSafeFormSlot(String(source.term?.slot ?? ""));
			const chrome = content ? false : isChromeRole(role) || inherited || fieldSlot;
			const propagates = chrome && (role === "" || resolveSurfacePolicy(role).inheritsChrome);
			return {
				chrome: propagates,
				listScope: contentBoundary ? "" : /^omp\.(?:prefs\.editor|composer\.line|setup\.(?:glyph|updates|composer|theme))$/.test(role)
					? role : !role || role === "omp.select" || role === "omp.form.field" ? parent.listScope : "",
				slash: parent.slash || (role === "omp.autocomplete" && source.term?.descriptionRows !== undefined),
				hotkeys:
					parent.hotkeys ||
					(role === "omp.report" && source.term?.title === "Keyboard Shortcuts") ||
					role === "omp.overlay.hotkeys",
				fieldSlots:
					!contentBoundary &&
					(role === "omp.form.field" || (role === "" && parent.fieldSlots)),
				contentBoundary,
			};
		}
		node.children = () => {
			const list = children();
			for (const child of list) visit(child, ownContext);
			return list;
		};
	};
	for (const region of ["main", "dock", "layer"] as const) {
		const read = surface[region];
		surface[region] = () => {
			const roots = read();
			for (const node of roots) {
				if (seen.has(node)) continue;
				const rootProps = node.props;
				visit(node, () => {
					const role = viewRole(rootProps());
					return {
						chrome:
							region === "layer" &&
							(role === "omp.app.screen" ||
								role.startsWith("omp.overlay") ||
								role.startsWith("omp.picker") ||
								node.kind === "picker" ||
								isChromeRole(role)),
						slash: false,
						hotkeys: false,
						fieldSlots: false,
						listScope: "",
						contentBoundary: false,
					};
				});
			}
			return roots;
		};
	}
}

export function translatePainterBlock(
	state: Di18nState,
	role: string,
	kind: string,
	block: PainterBlock,
	node: ViewNode,
): PainterBlock {
	return paintLabels(state.dictionary.snapshot, role, kind, block, node, {
		enabled: state.enabled,
		onTranslated: () => state.stats.translated++,
	});
}

/**
 * Wrap role painters that own fixed chrome and the picker kind painter that
 * dispatches private `term.look` registrations. Data rows carrying click
 * targets (`hit.item`) are never rewritten.
 */
function terminalLabels(state: Di18nState, paint: any): (kind: string, role: string) => void {
	const wrapped = new Set<string>();
	const wrapRole = (kind: string, role: string, prefix = false): void => {
		if (!role || !isChromeRole(role) || !paint.defineRolePainter || !paint.painterFor) return;
		const cacheKey = `${kind}|${role}${prefix ? ".*" : ""}`;
		if (wrapped.has(cacheKey)) return;
		const probeRole = prefix ? `${role}.__omp_di18n_probe` : role;
		const original = paint.painterFor({ kind, props: () => ({ role: probeRole }) });
		if (typeof original !== "function" || original.__ompDi18nPainter) return;
		wrapped.add(cacheKey);
		const localized = (node: ViewNode, cx: unknown): PainterBlock => {
			let block: PainterBlock;
			const props = node.props() as ViewProps;
			const activeRole = viewRole(props) || role;
			if (/^omp\.welcome(?:\.|$)/.test(activeRole) && props.term?.tip !== undefined) {
				const tip = translateTipText(state, props.term.tip, {
					role: activeRole,
					kind,
					path: "p.term.tip",
					renderer: "painter",
				});
				if (tip !== props.term.tip) {
					const originalProps = node.props;
					node.props = () => ({ ...props, term: { ...props.term, tip } });
					try {
						block = original(node, cx) as PainterBlock;
					} finally {
						node.props = originalProps;
					}
				} else {
					block = original(node, cx) as PainterBlock;
				}
			} else {
				block = original(node, cx) as PainterBlock;
			}
			if (!state.enabled) return block;
			return translatePainterBlock(state, activeRole, kind, block, node);
		};
		localized.__ompDi18nPainter = true;
		paint.defineRolePainter(kind, role, localized, prefix ? { prefix: true } : undefined);
	};

	if (typeof paint.rolePainterRegistrations === "function") {
		for (const key of [...paint.rolePainterRegistrations().keys()]) {
			const separator = key.indexOf("|");
			if (separator <= 0) continue;
			const kind = key.slice(0, separator);
			const spec = key.slice(separator + 1);
			const prefix = spec.endsWith(".*");
			wrapRole(kind, prefix ? spec.slice(0, -2) : spec, prefix);
		}
	}

	if (paint.definePainter && paint.painterFor) {
		for (const kind of ["picker", "prefs"]) {
			const original = paint.painterFor({ kind, props: () => ({}) });
			if (typeof original !== "function" || original.__ompDi18nPainter) continue;
			const localized = (node: ViewNode, cx: unknown): PainterBlock => {
				const block = original(node, cx) as PainterBlock;
				if (!state.enabled) return block;
				const props = node.props() as ViewProps;
				const fallbackRole = kind === "prefs" ? "omp.prefs" : "omp.picker";
				const role = viewRole(props) || props.term?.look || fallbackRole;
				return translatePainterBlock(state, role, kind, block, node);
			};
			localized.__ompDi18nPainter = true;
			paint.definePainter(kind, localized);
		}
	}

	return (kind, role) => wrapRole(kind, role);
}

function translateSettingsNode(node: any, translate: Translator): any {
	if (node.k === "prefs" && node.p?.title === "omp settings") {
		return translateNativePrefs(node, (text, path) =>
			translate(text, {
				role: "omp.prefs",
				kind: "prefs",
				path: path ?? "p",
				renderer: "view",
			}),
		);
	}
	if (!Array.isArray(node.c)) return node;
	const children = mapChanged(node.c, child => translateSettingsNode(child, translate));
	return children === node.c ? node : { ...node, c: children };
}

async function installPatches(state: Di18nState): Promise<string[]> {
	const applied: string[] = [];
	let tui: any;
	try {
		tui = await import("@oh-my-pi/pi-tui");
	} catch {
		return applied;
	}

	// OMP 19 sends a new prefs node on open and incremental props on tab changes.
	if (tui.UiNode) {
		try {
			const agent = await import("@oh-my-pi/pi-coding-agent");
			const revision = tui.signal(0);
			const localized = new WeakSet<object>();
			let registerPainter = (_kind: string, _role: string) => {};
			if (agent.InteractiveMode?.prototype && patchGetter(agent.InteractiveMode.prototype, "shell", shell => {
				if (shell?.surface && !localized.has(shell.surface)) {
					localized.add(shell.surface);
					localizeSurface(shell.surface, state, revision, registerPainter);
				}
				return shell;
			})) {
				state.invalidateViews = () => revision.set(revision.peek() + 1);
				applied.push("InteractiveMode.shell (terminal and native chrome)");
				try {
					const paint = await import("@oh-my-pi/pi-tui/term/paint");
					if (paint.defineRolePainter && paint.painterFor) {
						// Startup notices and the welcome card can enter static history before their node is visited.
						await Promise.allSettled([
							import("@oh-my-pi/pi-coding-agent/ui/styles/messages/notice"),
							import("@oh-my-pi/pi-coding-agent/ui/styles/welcome/index"),
						]);
						registerPainter = terminalLabels(state, paint);
					}
				} catch {
					// The shared surface still supplies the remaining display labels.
				}
				return applied;
			}
		} catch {
			// Hosts without an exposed interactive surface can still localize preferences below.
		}
		try {
			const { Reconciler } = await import("@oh-my-pi/pi-tui/native/reconcile");
			if (patchMethod(Reconciler.prototype, "reconcile", orig => function (this: any) {
				const frame = orig.call(this);
				if (!state.enabled) return frame;
				const translate = (text: string) => state.dictionary.snapshot.exact(text);
				for (const op of frame.ops) {
					if (op[0] === "add") {
						op[4] = translateSettingsNode(op[4], translate);
					} else if (op[0] === "set" && ("sections" in op[2] || "pages" in op[2] || "lead" in op[2])) {
						const node = this.resolve({ id: op[1] })?.at(-1);
						if (node?.kind === "prefs" && node.props().title === "omp settings") {
							op[2] = translateNativePrefs({ k: "prefs", p: op[2] }, translate).p;
						}
					}
				}
				return frame;
			})) applied.push("Reconciler.reconcile (native prefs)");
		} catch {
			// This build does not expose the native settings renderer.
		}
	}
	return applied;
}

// ---------------------------------------------------------------------------
// Extension entry
// ---------------------------------------------------------------------------

export default async function ompDi18n(pi: any): Promise<void> {
	const state = getState();
	pi.registerMessageRenderer?.("omp-di18n.runtime", () => undefined);
	const initialLoad = await state.dictionary.reload();
	const dictCount = initialLoad.ok ? initialLoad.count : state.dictionary.snapshot.size;
	const runtimePaths = await resolveRuntimeStatePaths();
	state.runtimeStore = new RuntimeStateStore(runtimePaths);
	state.misses = await MissJournal.open(state.runtimeStore);

	const report = (ctx: any, msg: string, kind: "info" | "warning" = "info") => {
		try {
			ctx?.ui?.notify?.(`[di18n] ${msg}`, kind);
		} catch {
			// headless
		}
	};
	if (!initialLoad.ok) report(undefined, `字典加载失败：${initialLoad.error.path}（${initialLoad.error.message}）`, "warning");

	const install = async (ctx?: any) => {
		if (state.installed) return;
		try {
			const applied = await installPatches(state);
			state.installed = applied.length > 0;
			await state.runtimeStore?.writeDebugReport({
				installed: state.installed,
				dictionarySize: state.dictionary.snapshot.size,
				patches: applied,
			});
			report(
				ctx,
				state.installed
					? `已启用 zh-CN 界面汉化（${dictCount} 条字典，patch: ${applied.join(", ")}）`
					: "未找到可 patch 的组件（omp 版本可能不兼容）",
				state.installed ? "info" : "warning",
			);
		} catch (e) {
			report(ctx, `汉化 patch 失败：${String(e)}`, "warning");
		}
	};

	pi.on?.("session_start", async (_e: unknown, ctx: any) => {
		await install(ctx).catch(() => {});
	});

	// /di18n — on | off | reload | stats | misses
	pi.registerCommand?.("di18n", {
		description: "omp-di18n：界面汉化开关与诊断",
		handler: async (args: string, ctx: any) => {
			const cmd = String(args ?? "").trim().toLowerCase();
			switch (cmd) {
				case "off":
					state.enabled = false;
					state.invalidateViews?.();
					report(ctx, "汉化已关闭（重启 omp 恢复默认）");
					return;
				case "on":
					state.enabled = true;
					state.invalidateViews?.();
					report(ctx, "汉化已开启");
					return;
				case "reload": {
					const result = await state.dictionary.reload();
					if (!result.ok) {
						report(ctx, `字典重载失败：${result.error.path}（${result.error.message}）`, "warning");
						return;
					}
					state.invalidateViews?.();
					report(ctx, `字典已重载：${result.count} 条`);
					return;
				}
				case "misses":
					report(ctx, `未翻译候选 ${state.misses?.size ?? 0} 条 → ${runtimePaths.missLog}`);
					return;
				default:
					report(
						ctx,
						`di18n: ${state.enabled ? "on" : "off"} · dict=${state.dictionary.snapshot.size} · translated=${state.stats.translated} · missed=${state.misses?.size ?? 0}（用法: /di18n on|off|reload|misses）`,
					);
			}
		},
	});
	await install();
}
