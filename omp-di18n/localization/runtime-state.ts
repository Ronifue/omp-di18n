import * as os from "node:os";
import * as path from "node:path";

export type MissRenderer = "painter" | "term" | "view";

export interface MissRecord {
	readonly text: string;
	readonly role: string;
	readonly kind: string;
	readonly path: string;
	readonly renderer: MissRenderer;
}

export interface RuntimeStatePaths {
	readonly agentDir: string;
	readonly directory: string;
	readonly missLog: string;
	readonly debugReport: string;
}

export interface DebugFailure {
	readonly adapter: string;
	readonly message: string;
}

export interface DebugReport {
	readonly installed: boolean;
	readonly dictionarySize: number;
	readonly patches: readonly string[];
	readonly failures?: readonly DebugFailure[];
	readonly skipped?: readonly string[];
}

interface ResolveRuntimeStateOptions {
	readonly agentDir?: string;
	readonly env?: Readonly<Record<string, string | undefined>>;
}

interface MissJournalOptions {
	readonly maxEntries?: number;
	readonly flushDelayMs?: number;
}

const DEFAULT_MAX_MISSES = 5000;
const DEFAULT_FLUSH_DELAY_MS = 2000;

function envPath(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}

/** Resolves the same profile-aware agent path when the host utility is unavailable. */
export function fallbackAgentDir(
	env: Readonly<Record<string, string | undefined>> = process.env,
): string {
	const profileName = envPath(env.OMP_PROFILE) ?? envPath(env.PI_PROFILE);
	const profile = profileName && profileName !== "default" ? profileName : undefined;
	if (!profile) {
		const override = envPath(env.PI_CODING_AGENT_DIR);
		if (override) return path.resolve(override);
	}
	const home = envPath(env.HOME) ?? envPath(env.USERPROFILE) ?? os.homedir();
	const configuredRoot = envPath(env.PI_CONFIG_DIR);
	const configRoot = configuredRoot
		? path.resolve(home, configuredRoot)
		: path.join(home, ".omp");
	return profile
		? path.join(configRoot, "profiles", profile, "agent")
		: path.join(configRoot, "agent");
}

export function createRuntimeStatePaths(agentDir: string): RuntimeStatePaths {
	const resolvedAgentDir = path.resolve(agentDir);
	const directory = path.join(resolvedAgentDir, "omp-di18n");
	return Object.freeze({
		agentDir: resolvedAgentDir,
		directory,
		missLog: path.join(directory, "omp-di18n.misses.jsonl"),
		debugReport: path.join(directory, "omp-di18n-debug.txt"),
	});
}

export async function resolveRuntimeStatePaths(
	options: ResolveRuntimeStateOptions = {},
): Promise<RuntimeStatePaths> {
	if (options.agentDir) return createRuntimeStatePaths(options.agentDir);
	return createRuntimeStatePaths(fallbackAgentDir(options.env));
}

export function formatDebugReport(report: DebugReport): string {
	const lines = [
		`installed=${report.installed}`,
		`dict=${report.dictionarySize}`,
		"patches:",
		...report.patches,
	];
	if (report.failures && report.failures.length > 0) {
		lines.push("failures:", ...report.failures.map(failure => `${failure.adapter}: ${failure.message}`));
	}
	if (report.skipped && report.skipped.length > 0) {
		lines.push("skipped:", ...report.skipped);
	}
	return `${lines.join("\n")}\n`;
}

export class RuntimeStateStore {
	readonly paths: RuntimeStatePaths;

	constructor(paths: RuntimeStatePaths) {
		this.paths = paths;
	}

	async writeMissRecords(records: readonly MissRecord[]): Promise<void> {
		const sorted = [...records].sort((left, right) =>
			`${left.role}\0${left.kind}\0${left.path}\0${left.text}`.localeCompare(
				`${right.role}\0${right.kind}\0${right.path}\0${right.text}`,
			),
		);
		const body = sorted.map(record => JSON.stringify(record)).join("\n");
		await Bun.write(this.paths.missLog, body ? `${body}\n` : "");
	}

	async readMissRecords(): Promise<readonly MissRecord[]> {
		let raw: string;
		try {
			raw = await Bun.file(this.paths.missLog).text();
		} catch (cause) {
			if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") return [];
			throw cause;
		}
		const records: MissRecord[] = [];
		for (const line of raw.split(/\r?\n/)) {
			if (!line.trim()) continue;
			try {
				const value: unknown = JSON.parse(line);
				if (
					value !== null &&
					typeof value === "object" &&
					typeof value.text === "string" &&
					typeof value.role === "string" &&
					typeof value.kind === "string" &&
					typeof value.path === "string" &&
					(value.renderer === "painter" || value.renderer === "term" || value.renderer === "view")
				) {
					records.push(value as MissRecord);
				}
			} catch {
				continue;
			}
		}
		return records;
	}

	async writeDebugReport(report: DebugReport): Promise<void> {
		await Bun.write(this.paths.debugReport, formatDebugReport(report));
	}
}

export class MissJournal {
	readonly #store: RuntimeStateStore;
	readonly #maxEntries: number;
	readonly #flushDelayMs: number;
	readonly #records = new Map<string, MissRecord>();
	#timer: ReturnType<typeof setTimeout> | null = null;

	static async open(store: RuntimeStateStore, options: MissJournalOptions = {}): Promise<MissJournal> {
		const journal = new MissJournal(store, options);
		const persisted = await store.readMissRecords();
		for (const record of persisted) journal.#add(record);
		return journal;
	}

	constructor(store: RuntimeStateStore, options: MissJournalOptions = {}) {
		this.#store = store;
		this.#maxEntries = options.maxEntries ?? DEFAULT_MAX_MISSES;
		this.#flushDelayMs = options.flushDelayMs ?? DEFAULT_FLUSH_DELAY_MS;
	}

	get size(): number {
		return this.#records.size;
	}

	record(record: MissRecord): boolean {
		return this.#add(record, true);
	}

	#add(record: MissRecord, schedule = false): boolean {
		const text = record.text.trim();
		if (!text) return false;
		const normalized: MissRecord = { ...record, text };
		const key = JSON.stringify([
			normalized.renderer,
			normalized.role,
			normalized.kind,
			normalized.path,
			normalized.text,
		]);
		if (this.#records.has(key) || this.#records.size >= this.#maxEntries) return false;
		this.#records.set(key, normalized);
		if (schedule) this.#scheduleFlush();
		return true;
	}

	clear(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#records.clear();
	}

	async flush(): Promise<void> {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		await this.#store.writeMissRecords([...this.#records.values()]);
	}

	#scheduleFlush(): void {
		if (this.#timer) return;
		this.#timer = setTimeout(() => {
			this.#timer = null;
			void this.flush().catch(() => {});
		}, this.#flushDelayMs);
		this.#timer.unref?.();
	}
}
