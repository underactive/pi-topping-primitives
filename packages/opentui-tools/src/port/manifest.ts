/**
 * The port manifest: `opentui-port.json` in the consumer repository. It names
 * the mockup source, the output directory and the exact set of files, so a port
 * is a function of the manifest and the source bytes and of nothing else.
 */
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

/** The file name the CLI looks for when `--manifest` is not given. */
export const MANIFEST_FILE = "opentui-port.json";

/** A validated manifest with every path resolved. */
export interface PortManifest {
	/** Absolute path of the manifest file. */
	readonly path: string;
	/** Absolute directory the manifest's paths are relative to. */
	readonly root: string;
	/** Absolute mockup source directory. */
	readonly sourceDir: string;
	/** Absolute directory that holds the generated files and nothing else. */
	readonly outDir: string;
	/** Absolute directory holding `cases/<name>.json` and `golden/<name>.json`. */
	readonly parityDir: string;
	/** Files to convert, relative to `sourceDir`, `/`-separated, sorted. */
	readonly files: readonly string[];
	/** The mockup theme module, relative to `sourceDir`, without an extension. */
	readonly theme: string;
	/** Listed files that hold design metadata and samples, sorted. */
	readonly dataModules: readonly string[];
	/** Listed files allowed to import `createCliRenderer`/`createRoot`, sorted. */
	readonly entries: readonly string[];
	/** Parity case names this consumer checks, in manifest order. */
	readonly cases: readonly string[];
}

/** Thrown for a manifest that cannot be read or does not validate. */
export class ManifestError extends Error {
	/** One line per problem, each naming the field it is about. */
	readonly problems: readonly string[];

	constructor(manifestPath: string, problems: readonly string[]) {
		super(
			[`${manifestPath}:`, ...problems.map((problem) => `  ${problem}`)].join(
				"\n",
			),
		);
		this.name = "ManifestError";
		this.problems = Object.freeze([...problems]);
	}
}

/**
 * Whether `error` is a {@link ManifestError}, from this copy of the package or
 * from another one. Checked by name because two copies define two classes.
 */
export function isManifestError(error: unknown): error is ManifestError {
	return (
		error instanceof Error &&
		error.name === "ManifestError" &&
		Array.isArray((error as { problems?: unknown }).problems)
	);
}

const KNOWN_KEYS: readonly string[] = [
	"$schema",
	"source",
	"out",
	"files",
	"theme",
	"dataModules",
	"entries",
	"parity",
	"cases",
];

/** One path segment: no leading dot, so `.` and `..` can never appear. */
const SEGMENT = "[A-Za-z0-9_@+-][A-Za-z0-9_@+.-]*";
const MODULE_PATTERN = new RegExp(`^(?:${SEGMENT}/)*${SEGMENT}$`);
const FILE_PATTERN = new RegExp(`^(?:${SEGMENT}/)*${SEGMENT}\\.tsx?$`);
const CASE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Drop a leading `./`, so `./theme` and `theme` name the same module. */
function stripDotSlash(value: string): string {
	return value.startsWith("./") ? value.slice(2) : value;
}

/** Whether `inner` is `outer` or lies inside it. Both absolute. */
function isWithin(outer: string, inner: string): boolean {
	const path = relative(outer, inner);
	return (
		path === "" ||
		(!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`))
	);
}

/** Where `file` is written, relative to the output directory. */
export function outputPathFor(file: string): string {
	return file.endsWith(".tsx") ? file.slice(0, -1) : file;
}

/**
 * The files a module specifier may resolve to, in TypeScript's order: the file
 * first, then the directory's index.
 */
export function moduleCandidates(module: string): string[] {
	return [
		`${module}.ts`,
		`${module}.tsx`,
		`${module}/index.ts`,
		`${module}/index.tsx`,
	];
}

function readStringArray(
	raw: Record<string, unknown>,
	key: string,
	problems: string[],
): string[] | undefined {
	const value = raw[key];
	if (value === undefined) return [];
	if (
		!Array.isArray(value) ||
		!value.every((item) => typeof item === "string")
	) {
		problems.push(`"${key}" must be an array of strings`);
		return undefined;
	}
	const items = value as string[];
	const seen = new Set<string>();
	for (const item of items) {
		if (seen.has(item)) problems.push(`"${key}" lists "${item}" twice`);
		seen.add(item);
	}
	return items;
}

function readPath(
	raw: Record<string, unknown>,
	key: string,
	problems: string[],
	fallback?: string,
): string | undefined {
	const value = raw[key];
	if (value === undefined && fallback !== undefined) return fallback;
	if (typeof value !== "string" || value.trim() === "") {
		problems.push(`"${key}" must be a non-empty string`);
		return undefined;
	}
	return value;
}

/** Byte order, not locale order: the same list sorts the same everywhere. */
function sorted(values: Iterable<string>): string[] {
	return [...values].sort((left, right) =>
		left < right ? -1 : left > right ? 1 : 0,
	);
}

/**
 * Validate a parsed manifest and resolve its paths against the directory of
 * `manifestPath`. Reports every problem at once.
 *
 * @throws ManifestError when anything is missing, mistyped or inconsistent.
 */
export function parseManifest(
	value: unknown,
	manifestPath: string,
): PortManifest {
	const path = resolve(manifestPath);
	const root = dirname(path);
	const problems: string[] = [];
	if (!isRecord(value)) {
		throw new ManifestError(path, ["the manifest must be a JSON object"]);
	}

	for (const key of Object.keys(value)) {
		if (!KNOWN_KEYS.includes(key)) {
			problems.push(`unknown key "${key}"`);
		}
	}

	const source = readPath(value, "source", problems);
	const out = readPath(value, "out", problems);
	const parity = readPath(
		value,
		"parity",
		problems,
		source === undefined ? "" : `${source}/../parity`,
	);
	const sourceDir = source === undefined ? root : resolve(root, source);
	const outDir = out === undefined ? root : resolve(root, out);
	const parityDir = resolve(root, parity ?? "");

	if (source !== undefined && out !== undefined) {
		if (isWithin(sourceDir, outDir) || isWithin(outDir, sourceDir)) {
			problems.push(
				`"out" and "source" must be separate directories: "out" holds generated files only`,
			);
		} else if (isWithin(outDir, root)) {
			problems.push(
				`"out" must be a directory below the manifest, not the manifest's own directory or a parent of it`,
			);
		}
	}

	const rawFiles = readStringArray(value, "files", problems);
	const files = new Set<string>();
	if (rawFiles !== undefined) {
		if (value.files === undefined || rawFiles.length === 0) {
			problems.push(`"files" must list at least one file`);
		}
		const outputs = new Map<string, string>();
		for (const file of rawFiles) {
			if (!FILE_PATTERN.test(file) || file.endsWith(".d.ts")) {
				problems.push(
					`"files": "${file}" must be a .ts or .tsx path relative to "source", written with "/" and without "." or ".." segments`,
				);
				continue;
			}
			const output = outputPathFor(file);
			const clash = outputs.get(output);
			if (clash !== undefined && clash !== file) {
				problems.push(
					`"files": "${clash}" and "${file}" would both be written to "${output}"`,
				);
			}
			outputs.set(output, file);
			files.add(file);
		}
	}

	let theme = "theme";
	const rawTheme = value.theme;
	if (rawTheme !== undefined) {
		const module =
			typeof rawTheme === "string"
				? stripDotSlash(rawTheme).replace(/\.tsx?$/, "")
				: "";
		if (!MODULE_PATTERN.test(module)) {
			problems.push(
				`"theme" must be a module path relative to "source", such as "./theme"`,
			);
		} else {
			theme = module;
		}
	}
	for (const candidate of moduleCandidates(theme)) {
		if (files.has(candidate)) {
			problems.push(
				`"files": "${candidate}" is the theme module; it is never emitted, so remove it from "files"`,
			);
		}
	}

	const dataModules = new Set<string>();
	for (const item of readStringArray(value, "dataModules", problems) ?? []) {
		const module = stripDotSlash(item).replace(/\.ts$/, "");
		const [file, fileTsx, index, indexTsx] = moduleCandidates(module);
		if (!MODULE_PATTERN.test(module)) {
			problems.push(
				`"dataModules": "${item}" must be a module path relative to "source", such as "topping/data"`,
			);
		} else if (file !== undefined && files.has(file)) {
			dataModules.add(file);
		} else if (index !== undefined && files.has(index)) {
			dataModules.add(index);
		} else if (
			(fileTsx !== undefined && files.has(fileTsx)) ||
			(indexTsx !== undefined && files.has(indexTsx))
		) {
			problems.push(
				`"dataModules": "${item}" is a .tsx file; a data module holds no JSX`,
			);
		} else {
			problems.push(
				`"dataModules": "${item}" is not in "files" (expected "${module}.ts")`,
			);
		}
	}

	const entries = new Set<string>();
	for (const item of readStringArray(value, "entries", problems) ?? []) {
		const file = stripDotSlash(item);
		if (files.has(file)) entries.add(file);
		else problems.push(`"entries": "${item}" is not in "files"`);
	}

	const cases = readStringArray(value, "cases", problems) ?? [];
	for (const name of cases) {
		if (!CASE_PATTERN.test(name)) {
			problems.push(
				`"cases": "${name}" must be a case name, the basename of parity/cases/<name>.json`,
			);
		}
	}

	if (problems.length > 0) throw new ManifestError(path, problems);
	return Object.freeze({
		path,
		root,
		sourceDir,
		outDir,
		parityDir,
		files: Object.freeze(sorted(files)),
		theme,
		dataModules: Object.freeze(sorted(dataModules)),
		entries: Object.freeze(sorted(entries)),
		cases: Object.freeze([...cases]),
	});
}

/**
 * Read and validate the manifest at `manifestPath`.
 *
 * @throws ManifestError when the file is missing, is not JSON or does not validate.
 */
export function loadManifest(manifestPath: string): PortManifest {
	const path = resolve(manifestPath);
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		throw new ManifestError(path, [
			"cannot read the manifest; pass --manifest <file> or run from the directory that holds opentui-port.json",
		]);
	}
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		throw new ManifestError(path, [
			`not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
		]);
	}
	return parseManifest(value, path);
}
