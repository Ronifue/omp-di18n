export type SurfaceKind = "content" | "chrome" | "neutral";
export type PainterAdapter = "role" | "labels";
export type TextPath = readonly string[];

export interface SurfacePolicy {
	readonly role: string;
	readonly surface: SurfaceKind;
	readonly inheritsChrome: boolean;
	readonly painterAdapters: readonly PainterAdapter[];
}

const CONTENT_ROLE = /^omp\.(?:assistant|user|tool(?!\.elided)|transcript|message|prompt|diff|thinking|presented|advisor|skill|figures?|embed|reads|report\.body|rewind\.(?:strip|branch)|status\.(?:hook|path|model|git|session(?:_name)?)|composer\.(?:agent|crumb|to)|approval\.(?:term|title|notes|details|code|cmd|ps1|shell|segment)|ask\.card\.body|jobs\.(?:title|command|output|out|caption|stream|sheet)|wait\.(?:command|output)|app\.(?:console|git(?:-narrow)?(?:\.(?:body|diff|message|subject|path|file|dir|author|avatar|side))?|logs|probe|ps|live|autoresearch)|overlay\.(?:console|hook-editor|hook-select|mcpAdd|omfg|cleanse|btw|btwHistory|plugin-settings)|login\.(?:answer|code|url|shortcut|lead|status)|toast\.status|usage\.dashboard|debug|context|cleanse|btw|copy|errorBanner|info|oauth|mcpAddWizard|pause|recap|task\.(?:assignment|nested)|custom\.delegation|mcp\.auth-link|collab\.qrcode|changelog|extensions\.(?:list|inspector)|hub\.transcript|annotationReview|panel|review|plan\.(?:doc|body|feedback|toc)|agent|tray|hud\.(?:job|jobs|todo|activity)|working\.label|notice\.(?:todo|ttsr|async)|picker\.title)(?:\.|$)/;

const CHROME_ROLE = /^omp\.(?:welcome|notice|toast|status(?:-block|\.(?:top|panel))?|footer|hint|working|tray|hud|actions|btn|composer|editor|overlay|picker|hotkeys|autocomplete|mention-picker|model-hub|model-browser|model-picker|hub|agents|jobs|setup|login|mcpAddWizard|planReview|planSave|extensions|info|pause|spotlight|form|select|sessions|history|tree|oauth|copy|hook|plugins|prefs|swipe|widget|statsNotice|approval|ask\.card|usage|report|errorBanner|recap|queue|track|changelog|app\.(?:git(?:-narrow|\.help)?|ibtn|qbtn))(?:\.|$)/;

const INHERIT_CHROME_ROLE = /^omp\.(?:btn|actions|overlay\.hints|hotkeys|hint|welcome|app\.(?:ibtn|qbtn))(?:\.|$)/;
const PAINTER_LABEL_ROLE = /^omp\.(?:setup(?:\.|$)|welcome$|model-hub$|rewind\.bar$|report$|approval(?:\.|$)|ask\.card(?:\.|$)|usage$|jobs(?:\.|$)|app\.git(?:\.|$)|prefs$)/;
const SAFE_FORM_SLOT = /^(?:label|description|hint|footer|previewLabel)$/;
const SAFE_NOTICE_MESSAGE = /^No default model selected\. Use \/login, set an API key environment variable, or select a local model with \/model or --model\.$/;

const SKIP_VIEW_ROLES = new Set([
	"omp.approval",
	"omp.ask.card",
	"omp.login",
	"omp.form.field",
	"omp.setup.model",
	"omp.setup.body",
	"omp.footer",
	"omp.status.top",
]);

const KIND_FIELDS: Readonly<Record<string, readonly TextPath[]>> = Object.freeze({
	card: [["head"], ["meta"]], section: [["head"]], rule: [["label"]],
	text: [["text"], ["spans"]], shimmer: [["text"], ["spans"]], badge: [["text"]],
	button: [["text"]], buttons: [["label"]], seg: [["spans"]], spinner: [["label"]],
	progress: [["label"]], list: [["empty"]], item: [["label"], ["detail"], ["hint"]],
	menu: [["text"], ["items", "*", "header"], ["items", "*", "label"], ["items", "*", "detail"], ["items", "*", "disabled"]],
	tabs: [["items", "*", "label"], ["items", "*", "badge"], ["items", "*", "title"], ["items", "*", "aria"], ["items", "*", "close"]],
	editor: [["placeholder"], ["prompt"], ["mode"]], input: [["placeholder"], ["prompt"], ["mode"]],
	overlay: [["head"], ["meta"]], toast: [["text"], ["sub"], ["label"]],
	picker: [["title"], ["subtitle"], ["noun"], ["placeholder"], ["message"], ["empty"], ["actions", "*", "label"], ["strip", "label"], ["strip", "items", "*", "label"], ["level", "label"], ["level", "detail"], ["level", "disabled"], ["level", "steps", "*", "label"]],
	tool: [["title"], ["meta"], ["note"], ["badges", "*", "text"], ["badges", "*", "title"], ["tools", "*", "label"], ["tools", "*", "disabled"]],
	attachment: [["meta"], ["error"]], kv: [["items", "*", "k"]], table: [["cols", "*", "head"]],
	meter: [["label"], ["total"], ["parts", "*", "label"], ["marks", "*", "title"]],
	chart: [["cols", "*", "label"], ["rows", "*"], ["series", "*", "label"], ["series", "*", "title"], ["marks", "*", "title"], ["summary"], ["xLabel"], ["yLabel"], ["points", "*", "label"], ["points", "*", "group"], ["points", "*", "tag"], ["points", "*", "title"]],
	agent: [["badges", "*", "text"], ["stats", "contextLabel"]], checklist: [["note"]],
	el: [["attrs", "title"], ["attrs", "aria-label"], ["attrs", "placeholder"]],
});

const TERM_FIELDS: readonly TextPath[] = Object.freeze([
	["term", "title"], ["term", "subtitle"], ["term", "heading"],
	["term", "subheading"], ["term", "tip"], ["term", "tips", "*"],
	["term", "empty"], ["term", "placeholder"], ["term", "footer"],
	["term", "sideLabel"], ["term", "tag"], ["term", "detail"],
	["term", "description"], ["term", "hint"], ["term", "hints"],
	["term", "hints", "*"], ["term", "head"], ["term", "meta"],
	["term", "status", "text"], ["term", "thinking", "label"],
	["term", "line", "label"], ["term", "line", "message"],
]);

export function resolveSurfacePolicy(role: string): SurfacePolicy {
	const content = role !== "" && CONTENT_ROLE.test(role);
	const chrome = !content && role !== "" && CHROME_ROLE.test(role);
	const painterAdapters: PainterAdapter[] = [];
	if (chrome) painterAdapters.push("role");
	if (role !== "" && PAINTER_LABEL_ROLE.test(role)) painterAdapters.push("labels");
	return Object.freeze({
		role,
		surface: content ? "content" : chrome ? "chrome" : "neutral",
		inheritsChrome: chrome && INHERIT_CHROME_ROLE.test(role),
		painterAdapters: Object.freeze(painterAdapters),
	});
}

export function isContentRole(role: string): boolean {
	return resolveSurfacePolicy(role).surface === "content";
}

export function isChromeRole(role: string): boolean {
	return resolveSurfacePolicy(role).surface === "chrome";
}

export function getKindFields(kind: string): readonly TextPath[] | undefined {
	return KIND_FIELDS[kind];
}

export function getTermFields(): readonly TextPath[] {
	return TERM_FIELDS;
}

export function isSafeFormSlot(slot: string): boolean {
	return SAFE_FORM_SLOT.test(slot);
}

export function isSafeNoticeMessage(text: string): boolean {
	return SAFE_NOTICE_MESSAGE.test(text);
}

export function isViewRoleSkipped(role: string): boolean {
	return SKIP_VIEW_ROLES.has(role);
}

export function shouldTranslatePainter(role: string, kind: string): boolean {
	if (!kind || isContentRole(role)) return false;
	return resolveSurfacePolicy(role).painterAdapters.length > 0;
}

export function validateSurfacePolicy(): readonly string[] {
	const failures: string[] = [];
	const probes: readonly [string, SurfaceKind][] = [
		["omp.assistant", "content"], ["omp.user", "content"],
		["omp.tool", "content"], ["omp.transcript", "content"],
		["omp.report.body", "content"], ["omp.rewind.strip", "content"],
		["omp.status.model", "content"], ["omp.approval.cmd", "content"],
		["omp.jobs.output", "content"], ["omp.wait.output", "content"],
		["omp.app.console", "content"], ["omp.overlay.console", "content"],
		["omp.login.status", "content"], ["omp.notice.todo", "content"],
		["omp.tool.elided", "neutral"], ["omp.prefs", "chrome"],
		["omp.setup.model", "chrome"], ["omp.welcome", "chrome"],
		["omp.unknown", "neutral"],
	];
	for (const [role, expected] of probes) {
		const actual = resolveSurfacePolicy(role).surface;
		if (actual !== expected) failures.push(`${role}: expected ${expected}, got ${actual}`);
	}
	if (!resolveSurfacePolicy("omp.welcome").inheritsChrome) failures.push("omp.welcome must inherit chrome");
	if (!resolveSurfacePolicy("omp.approval").painterAdapters.includes("labels")) failures.push("omp.approval label painter is unreachable");
	for (const role of [
		"omp.welcome", "omp.model-hub", "omp.rewind.bar", "omp.report",
		"omp.approval", "omp.ask.card", "omp.usage", "omp.jobs",
		"omp.app.git", "omp.prefs", "omp.setup",
	]) {
		if (!resolveSurfacePolicy(role).painterAdapters.includes("labels")) {
			failures.push(`${role}: painter-label rule is unreachable`);
		}
	}
	for (const [kind, paths] of Object.entries(KIND_FIELDS)) {
		if (getKindFields(kind) !== paths || paths.length === 0) failures.push(`${kind}: kind-field rule is unreachable`);
	}
	if (resolveSurfacePolicy("omp.usage.dashboard").painterAdapters.includes("labels")) {
		failures.push("omp.usage.dashboard is content and must not reach painter-label rules");
	}
	return Object.freeze(failures);
}
