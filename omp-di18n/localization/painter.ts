import { DictionarySnapshot } from "./dictionary";
import { isContentRole, shouldTranslatePainter } from "./surface-policy";

export interface PainterHit {
	readonly row: number;
	readonly item?: string;
	readonly act?: string;
}

export interface PainterBlock {
	readonly rows: readonly string[];
	readonly hits?: readonly PainterHit[];
	readonly [key: string]: unknown;
}

export interface PainterNode {
	props(): { readonly term?: Record<string, unknown> } & Record<string, unknown>;
}

type LabelFilter = "approval" | "ask" | "report" | "rewind" | "prefs";
interface LabelGroup {
	readonly role: RegExp;
	readonly keys: readonly string[];
	readonly filter?: LabelFilter;
	readonly preserveWidth?: boolean;
	readonly match?: "substring" | "whole";
}

const ANSI_RE = /\x1b\[[0-9;]*m/g;
const ANSI_SPLIT_RE = /(\x1b\[[0-9;]*m)/;
const BOX_CHAR_RE = /[│┃╎┆╽╿]/;

const LOGIN_STATUS: Record<string, string> = { valid: "logged in", invalid: "invalid", checking: "checking" };
const PREFS_LABELS = ["Preview:", "No matching settings", "No settings available", "Loading installed plugins…", "(preview not available)", "Type to search"];

const LABEL_GROUPS: readonly LabelGroup[] = [
	{ role: /^omp\.setup\.outro$/, match: "substring", keys: ["Setup saved", "Handing off to the normal CLI…"] },
	{ role: /^omp\.setup\.sign-in$/, keys: ["Pick a provider to sign in — you can connect more than one."] },
	{ role: /^omp\.setup\.sheet$/, keys: ["Type to search"] },
	{ role: /^omp\.welcome$/, match: "substring", keys: ["Tip:", "New", "next launch", "update failed", "updating…"] },
	{ role: /^omp\.model-hub$/, keys: ["Models", "Roles", "All available models", "All models", "Kind:", "All", "type to search", "providers", "models", "close", "kind", "New role", "New fallback chain", "Add fallback", "Adding fallback for", "Replacing fallback of", "Recently used models", "Model roles", "not configured", "refreshing model list…"] },
	{ role: /^omp\.rewind\.bar$/, filter: "rewind", keys: ["Rewind", "pick the point to continue from", "step", "filter", "rewind", "earlier turns", "expand", "cancel", "show all"] },
	{ role: /^omp\.report$/, filter: "report", keys: ["to close", "scroll"] },
	{ role: /^omp\.approval(?:\.|$)/, filter: "approval", keys: ["Deny and send message", "deny and send", "approve", "deny", "choose", "select", "scroll", "less", "details", "type to deny and steer"] },
	{ role: /^omp\.ask\.card(?:\.|$)/, filter: "ask", keys: ["Ask", "answered", "hidden", "show", "composer", "expand", "collapse", "less", "details", "more"] },
	{ role: /^omp\.usage$/, keys: ["Usage", "Usage · Details", "Overview", "Details", "Refresh", "Activity", "Tightest quota", "Past year", "Last 30 days", "Busiest day", "No usage data available.", "No quotas reported", "Nothing used on any quota yet.", "Loading usage history…", "Usage history unavailable.", "Session AI Credits", "unavailable", "expired", "usable", "resets", "accounts", "no limits", "more", "weeks"] },
	{ role: /^omp\.jobs(?:\.|$)/, keys: ["Background jobs", "Background Jobs", "No background jobs", "Running", "running", "Done", "done", "Failed", "failed", "Cancelled", "cancelled", "Stopped", "stopped", "Agent", "Directory", "PIDs", "Exit code", "Full output", "Follow live", "Following", "No output yet", "cwd", "pid", "exit", "more command lines"] },
	{ role: /^omp\.app\.git(?:\.|$)/, keys: ["Unstaged Files", "Staged Files", "Stage All", "Path", "Tree", "What should we stage?", "Amend previous commit", "Commit summary", "Description", "Working tree clean", "showing committed", "file change", "file changes", "authored", "parent:", "Nothing to stage", "No commits yet", "Stage", "Unstage", "Commit"] },
	{ role: /^omp\.prefs$/, filter: "prefs", keys: [...PREFS_LABELS, "Search settings", "No matches", "to save", "to cancel", "to select", "to toggle", "to switch tabs", "to change", "to close", "to jump tabs", "to exit search", "to jump sections", "to settings", "to go back", "Click", "drag selected items to reorder", "move", "1-9 place", "Clear field to unset"] },
];

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function width(value: string): number {
	return Bun.stringWidth(value);
}

function padToWidth(original: string, translated: string): string {
	const deficit = width(original) - width(translated);
	if (deficit <= 0) return translated;
	const padding = " ".repeat(deficit);
	if (!BOX_CHAR_RE.test(translated)) return translated + padding;
	const matches = [...translated.matchAll(/[│┃╎┆╽╿]/g)];
	const last = matches.at(-1);
	if (!last || last.index === undefined) return translated + padding;
	return translated.slice(0, last.index) + padding + translated.slice(last.index);
}

function visibleLabel(row: string): string {
	return row.replace(ANSI_RE, "").replace(/^[\s│┃║]+|[\s│┃║]+$/g, "");
}

function replaceLabels(line: string, dict: DictionarySnapshot, keys: readonly string[], preserveWidth: boolean, match: "substring" | "whole"): string {
	if (match === "whole" && !keys.includes(visibleLabel(line))) return line;
	const candidates = keys.filter(key => dict.get(key) !== undefined).sort((left, right) => right.length - left.length);
	if (candidates.length === 0) return line;
	const pattern = new RegExp(`(?<![A-Za-z0-9_])(?:${candidates.map(escapeRegExp).join("|")})(?![A-Za-z0-9_])`, "g");
	return line.split(ANSI_SPLIT_RE).map(part => {
		if (ANSI_SPLIT_RE.test(part)) return part;
		return part.replace(pattern, key => {
			const value = dict.get(key) ?? key;
			return preserveWidth ? padToWidth(key, value) : value;
		});
	}).join("");
}

function labelEligible(filter: LabelFilter | undefined, index: number, rowCount: number, term: Record<string, unknown> | undefined, row: string, editor: boolean): boolean {
	if (!filter) return true;
	if (filter === "approval") return index === rowCount - 2;
	if (filter === "ask") return index === 0 || rowCount === 1 || index === rowCount - 2;
	if (filter === "report") return index >= rowCount - 2;
	if (filter === "rewind") return index === 1 || (index === rowCount - 2 && !term?.filter);
	if (index === rowCount - 2) return true;
	const visible = visibleLabel(row);
	if (editor && !row.includes("\x1b[7m") && (visible === "No matches" || /(?:to (?:select|save|toggle) · |· Clear field to unset|· 1-9 place · )/.test(visible))) return true;
	return PREFS_LABELS.includes(visible);
}

function pluginSettingsHint(row: string, dict: DictionarySnapshot): string {
	const visible = visibleLabel(row);
	const prefix = /^\S+\/\S+ to change · Type to search · \S+ /.exec(visible);
	if (!prefix) return row;
	const source = prefix[0] + "to cancel";
	if (visible !== source && !(visible.endsWith("…") && source.startsWith(visible.slice(0, -1)))) return row;
	const translated = dict.translate(source, "omp.prefs");
	if (translated === source || width(translated) > width(visible)) return row;
	return row.replace(visible, () => padToWidth(visible, translated));
}

function prefsFooter(row: string, dict: DictionarySnapshot, keys: readonly string[]): string {
	const translated = replaceLabels(row, dict, keys, false, "substring");
	const completed = translated.replace(/(?:Type(?: to(?: [a-z]*)?)?|to [a-z ]+)…/g, fragment => {
		const options = keys.filter(key => key.startsWith(fragment.slice(0, -1)));
		return options.length === 1 ? dict.get(options[0]!) ?? fragment : fragment;
	});
	return padToWidth(row, width(completed) <= width(row) ? completed : translated);
}

export interface PainterTranslateOptions {
	readonly enabled?: boolean;
	readonly onTranslated?: () => void;
}

export function translatePainterBlock(dict: DictionarySnapshot, role: string, _kind: string, block: PainterBlock, node: PainterNode, options: PainterTranslateOptions = {}): PainterBlock {
	if (options.enabled === false || isContentRole(role) || !block.rows.length || !shouldTranslatePainter(role, _kind)) return block;
	const prefs = role === "omp.prefs";
	const itemRows = new Map<number, string>();
	for (const hit of block.hits ?? []) {
		if (typeof hit.item === "string" && !(prefs && hit.item === "content")) itemRows.set(hit.row, hit.item);
	}
	const { term, query, editing } = node.props();
	const oauth = role === "omp.setup.sheet" && term?.look === "omp.oauth";
	const statuses = oauth ? term.statuses as Record<string, string> : undefined;
	const sources = oauth ? term.sources as Record<string, string> : undefined;
	const content = prefs && query ? block.hits?.find(hit => hit.item === "editor" || hit.item === "content") : undefined;
	let changed = false;
	const rows = block.rows.map((row, index) => {
		const item = itemRows.get(index);
		if (item !== undefined) {
			const label = LOGIN_STATUS[statuses?.[item] ?? ""];
			const translated = label && dict.get(label);
			if (!label || !translated) return row;
			const start = row.lastIndexOf(" " + label);
			if (start < 0 || !sources?.[item]) return row;
			const suffix = row.slice(start + 1 + label.length);
			if (!Bun.stripANSI(suffix).startsWith(` (${sources[item]})`)) return row;
			changed = true;
			options.onTranslated?.();
			return padToWidth(row, row.slice(0, start + 1) + translated + suffix);
		}
		if ((role === "omp.setup.splash" || (role === "omp.setup.scene" && term?.dissolve)) && (index === block.rows.length - 1 || block.rows.length < 3)) {
			const next = row.replace(/(?:press [^\x1b]+? )?to skip/, hint => padToWidth(hint, dict.translate(hint, role)));
			if (next !== row) { changed = true; options.onTranslated?.(); }
			return next;
		}
		if (content && index === content.row - 1) {
			const next = row.replace(/\d+ match(?:es)?(?=(?:\x1b\[[0-9;]*m|[\s│┃║|])*$)/, count => padToWidth(count, dict.translate(count)));
			if (next !== row) { changed = true; options.onTranslated?.(); }
			return next;
		}
		let next = prefs && term?.body ? pluginSettingsHint(row, dict) : row;
		if (next !== row) options.onTranslated?.();
		for (const group of LABEL_GROUPS) {
			if (!group.role.test(role) || !labelEligible(group.filter, index, block.rows.length, term, row, Boolean(editing))) continue;
			const replacement = prefs && index === block.rows.length - 2
				? prefsFooter(row, dict, group.keys)
				: replaceLabels(next, dict, group.keys, group.preserveWidth ?? true, group.match ?? (group.filter ? "substring" : "whole"));
			if (replacement !== next) {
				options.onTranslated?.();
				next = replacement;
				break;
			}
		}
		if (next !== row) changed = true;
		return next;
	});
	return changed ? { ...block, rows } : block;
}
