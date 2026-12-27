type DictionaryEntries = Readonly<Record<string, string>>;

interface TemplateMatcher {
	readonly re: RegExp;
	readonly to: string;
	readonly roles?: readonly string[];
}

interface ExactMatch {
	readonly matched: boolean;
	readonly text: string;
}

export type DictionaryLoadFailureReason = "read" | "parse" | "shape" | "entry";

export interface DictionaryLoadError {
	readonly path: string;
	readonly reason: DictionaryLoadFailureReason;
	readonly message: string;
	readonly key?: string;
}

export type DictionaryLoadResult =
	| { readonly ok: true; readonly snapshot: DictionarySnapshot; readonly count: number }
	| { readonly ok: false; readonly error: DictionaryLoadError };

const ANSI_RE = /\x1b\[[0-9;]*m/g;

const STATUS_ZH: Readonly<Record<string, string>> = Object.freeze({
	on: "开",
	off: "关",
	headless: "无头",
	none: "无",
	ready: "就绪",
	blocked: "已阻塞",
	enabled: "已启用",
	disabled: "已禁用",
	available: "可用",
	paused: "已暂停",
	inactive: "未激活",
	"not in collab": "未在协作中",
	"blocked by plan mode": "被计划模式阻塞",
	"plan mode inactive": "计划模式未激活",
	"drop context, keep session": "丢弃上下文，保留会话",
	"choose provider": "选择 provider",
});

const DYN_RULES: readonly (readonly [RegExp, (match: RegExpExecArray) => string])[] = Object.freeze([
	[/^(\d[\d,]*(?:\.\d+)?[KMB]?) of (\d[\d,]*(?:\.\d+)?[KMB]?) tokens$/, match => `${match[1]} / ${match[2]} 个词元`],
	[/^(\d+) skills$/, match => `${match[1]} 个技能`],
	[/^New version (\S+) is available\. Run: (.+)$/, match => `新版本 ${match[1]} 可用。运行：${match[2]}`],
	[/^Context: (\d+%) \((.+)\)$/, match => `上下文：${match[1]}（${match[2]}）`],
	[/^Tools: (\d+) active \/ (\d+) available$/, match => `工具：${match[1]} 启用 / ${match[2]} 可用`],
	[/^Force: (\d+) active tools$/, match => `Force：${match[1]} 个活跃工具`],
	[/^Compact: context (\d+%) used$/, match => `Compact：上下文已用 ${match[1]}`],
	[/^Plan mode enabled\. Plan file: (.+)$/, match => `计划模式已启用。计划文件：${match[1]}`],
	[/^Model: (.+)$/, match => `模型：${match[1]}`],
	[/^Setup step (\d+) of (\d+)$/, match => `设置：第 ${match[1]} 步，共 ${match[2]} 步`],
	[/^Ask \((\d+)s\)$/, match => `询问（${match[1]} 秒）`],
	[/^Ask \((\d+)s\) · (\d+) of (\d+) answered$/, match => `询问（${match[1]} 秒）· 已回答 ${match[2]}/${match[3]}`],
	[/^(\d+) of (\d+) answered$/, match => `已回答 ${match[1]}/${match[2]}`],
	[/^Background jobs · (\d+) running$/, match => `后台任务 · ${match[1]} 个运行中`],
	[/^([\d,]+) (model|models)$/, match => `${match[1]} 个模型`],
	[/^([\d,]+) (session|sessions)$/, match => `${match[1]} 个会话`],
	[/^([\d,]+) (file|files)$/, match => `${match[1]} 个文件`],
	[/^([\d,]+) (agent|agents)$/, match => `${match[1]} 个代理`],
	[/^([\d,]+) (job|jobs)$/, match => `${match[1]} 个任务`],
	[/^([\d,]+) (account|accounts)$/, match => `${match[1]} 个账户`],
	[/^([\d,]+) (call|calls) without billing frame$/, match => `${match[1]} 次调用缺少计费帧`],
	[/^\+?(\d+) more command lines?$/, match => `还有 ${match[1]} 行命令`],
	[/^\+?(\d+) more$/, match => `还有 ${match[1]} 项`],
	[/^checked (.+) ago$/, match => `检查于 ${match[1]} 前`],
	[/^last (\d+) weeks?$/, match => `最近 ${match[1]} 周`],
	[/^(\d+) resets?, (\d+) usable$/, match => `${match[1]} 次重置，其中 ${match[2]} 次可用`],
	[/^(\d+) resets?$/, match => `${match[1]} 次重置`],
	[/^(\d+) file changes? on$/, match => `${match[1]} 个文件变更，基于`],
	[/^(.{1,40}?) mode (enabled|disabled)\.?$/, match => `${match[1]} 模式已${match[2] === "enabled" ? "启用" : "关闭"}。`],
	[
		/^(·?\s*)(.*?)\s*\((\d+)([smhd])\s*ago\)$/,
		match =>
			`${match[1]}${match[2]}(${match[3]}${{ s: "秒", m: "分", h: "时", d: "天" }[match[4] as "s" | "m" | "h" | "d"]}前)`,
	],
]);

function normalizeDash(text: string): string {
	return text.replace(/[—–−]/g, "-");
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function applyTemplate(template: string, captures: readonly string[]): string {
	let index = 0;
	return template.replace(/\$\{[^}]*\}/g, () => captures[index++] ?? "");
}

export function templateKey(key: string): { pattern: string; roles?: string[] } {
	const scope = /^@(omp\.[\w.,-]+) /.exec(key);
	return { pattern: key.slice(scope?.[0].length ?? 0), roles: scope?.[1]?.split(",") };
}

function readError(path: string, reason: DictionaryLoadFailureReason, message: string, key?: string): DictionaryLoadResult {
	return { ok: false, error: { path, reason, message, ...(key === undefined ? {} : { key }) } };
}

function causeMessage(cause: unknown): string {
	return cause instanceof Error ? cause.message : String(cause);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Immutable dictionary data and all caches derived exclusively from it. */
export class DictionarySnapshot {
	readonly #dict: DictionaryEntries;
	readonly #dictNorm: DictionaryEntries;
	readonly #normalizedKeys: readonly string[];
	readonly #keys: readonly string[];
	readonly #templates: readonly TemplateMatcher[];
	readonly #linePattern: RegExp | null;

	constructor(entries: DictionaryEntries) {
		const dict: Record<string, string> = Object.create(null);
		const normalized: Record<string, string> = Object.create(null);
		const keys: string[] = [];
		for (const [key, value] of Object.entries(entries)) {
			if (!key || typeof value !== "string" || !value) continue;
			dict[key] = value;
			keys.push(key);
			const normalizedKey = normalizeDash(key);
			if (!Object.hasOwn(normalized, normalizedKey)) normalized[normalizedKey] = value;
		}
		keys.sort();
		this.#dict = Object.freeze(dict);
		this.#dictNorm = Object.freeze(normalized);
		this.#keys = Object.freeze(keys);
		this.#normalizedKeys = Object.freeze(Object.keys(normalized).sort());
		this.#templates = Object.freeze(
			Object.entries(dict)
				.filter(([key]) => key.includes("${"))
				.map(([key, to]) => {
					const { pattern, roles } = templateKey(key);
					const parts = pattern.split(/\$\{[^}]*\}/);
					const slot = roles ? "([^\\r\\n]{0,512}?)" : "([\\s\\S]*?)";
					return { re: new RegExp(`^${parts.map(escapeRegExp).join(slot)}$`), to, roles, specificity: parts.join("").length, parts: parts.length };
				})
				.sort((left, right) => right.specificity - left.specificity || left.parts - right.parts),
		);
		const lineKeys = keys
			.filter(key => key.length >= 3 && !key.includes("${") && !/^[a-z]+$/.test(key))
			.sort((left, right) => right.length - left.length);
		this.#linePattern =
			lineKeys.length === 0
				? null
				: new RegExp(
						`(?<![A-Za-z0-9_])(?:${lineKeys.map(escapeRegExp).join("|")})(?![A-Za-z0-9_])`,
						"g",
					);
	}

	get size(): number {
		return this.#keys.length;
	}

	get keys(): readonly string[] {
		return this.#keys;
	}

	get(text: string): string | undefined {
		if (Object.hasOwn(this.#dict, text)) return this.#dict[text];
		const normalized = normalizeDash(text);
		return Object.hasOwn(this.#dictNorm, normalized) ? this.#dictNorm[normalized] : undefined;
	}

	hasPrefix(prefix: string): boolean {
		const normalized = normalizeDash(prefix);
		return this.#normalizedKeys.some(key => key.startsWith(normalized));
	}

	exact(text: string): string {
		return this.#matchExact(text).text;
	}

	translate(text: string, role = ""): string {
		const exact = this.#matchExact(text, role);
		if (exact.matched) return exact.text;
		if (text.includes("\x1b")) {
			const clean = text.replace(ANSI_RE, "");
			const translated = this.translate(clean, role);
			return translated === clean ? text : text.replace(clean, translated);
		}
		for (const [pattern, format] of DYN_RULES) {
			const match = pattern.exec(text);
			if (match) return format(match);
		}
		const composed = /^(.{1,80}?): (.+)$/.exec(text);
		if (composed) {
			const label = this.#matchExact(composed[1]!).text;
			const rest = STATUS_ZH[composed[2]!.toLowerCase()] ?? this.#matchExact(composed[2]!).text;
			if (label !== composed[1] || rest !== composed[2]) return `${label}: ${rest}`;
		}
		return text;
	}

	replaceInline(text: string): string {
		if (!this.#linePattern) return text;
		this.#linePattern.lastIndex = 0;
		const replaced = text.replace(this.#linePattern, match => this.#dict[match] ?? match);
		this.#linePattern.lastIndex = 0;
		return replaced;
	}

	#matchExact(text: string, role = ""): ExactMatch {
		if (Object.hasOwn(this.#dict, text)) return { matched: true, text: this.#dict[text]! };
		const normalized = normalizeDash(text);
		if (Object.hasOwn(this.#dictNorm, normalized)) return { matched: true, text: this.#dictNorm[normalized]! };
		for (const template of this.#templates) {
			if (template.roles && !template.roles.some(scope => role === scope || role.startsWith(scope + "."))) continue;
			const match = template.re.exec(text);
			if (match) return { matched: true, text: applyTemplate(template.to, match.slice(1)) };
		}
		return { matched: false, text };
	}
}

export async function readDictionary(path: string): Promise<DictionaryLoadResult> {
	let raw: string;
	try {
		raw = await Bun.file(path).text();
	} catch (cause) {
		return readError(path, "read", causeMessage(cause));
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (cause) {
		return readError(path, "parse", causeMessage(cause));
	}
	if (!isRecord(parsed)) return readError(path, "shape", "Dictionary root must be a JSON object");
	const keys = new Set<string>();
	for (const token of raw.matchAll(/("(?:\\.|[^"\\])*")\s*(:?)/g)) {
		if (!token[2]) continue;
		const key = JSON.parse(token[1]!) as string;
		if (keys.has(key)) return readError(path, "entry", "Duplicate dictionary key", key);
		keys.add(key);
	}
	const entries: Record<string, string> = Object.create(null);
	for (const [key, value] of Object.entries(parsed)) {
		if (!key) return readError(path, "entry", "Dictionary keys must not be empty", key);
		if (typeof value !== "string" || !value) {
			return readError(path, "entry", "Dictionary values must be non-empty strings", key);
		}
		entries[key] = value;
	}
	const snapshot = new DictionarySnapshot(entries);
	return { ok: true, snapshot, count: snapshot.size };
}

/** Owns the last valid snapshot and serializes reloads so an older read cannot win. */
export class DictionaryStore {
	readonly #path: string;
	#snapshot = new DictionarySnapshot({});
	#reloadTail: Promise<void> = Promise.resolve();

	constructor(dictionaryPath: string) {
		this.#path = dictionaryPath;
	}

	get snapshot(): DictionarySnapshot {
		return this.#snapshot;
	}

	reload(): Promise<DictionaryLoadResult> {
		const result = this.#reloadTail.then(async (): Promise<DictionaryLoadResult> => {
			const loaded = await readDictionary(this.#path);
			if (loaded.ok) this.#snapshot = loaded.snapshot;
			return loaded;
		});
		this.#reloadTail = result.then(
			() => undefined,
			() => undefined,
		);
		return result;
	}
}
