/**
 * The port as a function: manifest and mockup source in, generated files out.
 * `convert` writes nothing, so `check` can call it to compare and the CLI can
 * call it to preview. `writeGenerated` is the only thing that touches `out`.
 */
import {
	type Dirent,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmdirSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { convertSource, type PortIssue } from "./convert-source.js";
import { formatHeader, parseGenerated, sha256 } from "./header.js";
import {
	moduleCandidates,
	outputPathFor,
	type PortManifest,
} from "./manifest.js";
import { PRINTER_TYPESCRIPT_VERSION } from "./rules.js";

/** One file the port produces. */
export interface GeneratedFile {
	/** Mockup file it came from, relative to the manifest's `source`. */
	readonly source: string;
	/** Where it goes, relative to the manifest's `out`. */
	readonly path: string;
	/** The whole file: header line, then body. */
	readonly text: string;
	/** SHA-256 of the mockup file's bytes. */
	readonly sourceHash: string;
}

/** The outcome of converting every file a manifest lists. */
export interface ConvertResult {
	/** One entry per listed file, sorted by `path`. Empty when there are issues. */
	readonly files: readonly GeneratedFile[];
	/** Everything refused, sorted by file then line. */
	readonly issues: readonly PortIssue[];
}

function isFile(path: string): boolean {
	try {
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

/**
 * Convert every file the manifest lists. Reads the mockup source; writes
 * nothing.
 *
 * All-or-nothing: one issue anywhere leaves `files` empty, so a caller cannot
 * write half a port.
 */
export function convert(manifest: PortManifest): ConvertResult {
	const issues: PortIssue[] = [];
	if (ts.version !== PRINTER_TYPESCRIPT_VERSION) {
		// The printer decides every byte of a body, so another version is
		// another converter, and its output would fail `--check` elsewhere.
		issues.push({
			file: "typescript",
			line: 0,
			message: `is ${ts.version}, but generated files are printed with ${PRINTER_TYPESCRIPT_VERSION}; reinstall so this package gets its pinned dependency`,
		});
		return { files: [], issues };
	}

	if (!existsSync(manifest.sourceDir)) {
		// One line instead of one per listed file. This is what a full check
		// meets in CI, where the mockup repository is not checked out.
		issues.push({
			file: manifest.sourceDir,
			line: 0,
			message: `is the manifest's "source" directory and does not exist; converting needs the mockup source (an offline check does not)`,
		});
		return { files: [], issues };
	}

	const exists = (path: string): boolean =>
		isFile(join(manifest.sourceDir, ...path.split("/")));
	if (!moduleCandidates(manifest.theme).some(exists)) {
		issues.push({
			file: manifest.theme,
			line: 0,
			message: `is the manifest's "theme" module, but no ${manifest.theme}.ts was found in the mockup source`,
		});
	}

	const listed = new Set(manifest.files);
	const files: GeneratedFile[] = [];
	for (const file of manifest.files) {
		if (!exists(file)) {
			issues.push({
				file,
				line: 0,
				message: `is listed in the manifest's "files" but was not found in the mockup source`,
			});
			continue;
		}
		const bytes = readFileSync(join(manifest.sourceDir, ...file.split("/")));
		const result = convertSource({
			file,
			text: bytes.toString("utf8"),
			files: listed,
			theme: manifest.theme,
			exists,
			isEntry: manifest.entries.includes(file),
			isDataModule: manifest.dataModules.includes(file),
		});
		issues.push(...result.issues);
		if (result.body === undefined) continue;
		const sourceHash = sha256(bytes);
		files.push({
			source: file,
			path: outputPathFor(file),
			text: formatHeader(file, sourceHash, result.body) + result.body,
			sourceHash,
		});
	}

	if (issues.length > 0) return { files: [], issues };
	files.sort((left, right) =>
		left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
	);
	return { files, issues: [] };
}

/**
 * Every file under `directory`, relative and `/`-separated, sorted. Entries
 * whose name starts with a dot are not part of a port and are skipped.
 */
export function listOutputFiles(directory: string): string[] {
	const found: string[] = [];
	const walk = (current: string, prefix: string): void => {
		let entries: Dirent[];
		try {
			entries = readdirSync(current, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			if (entry.name.startsWith(".")) continue;
			const path = `${prefix}${entry.name}`;
			if (entry.isDirectory()) walk(join(current, entry.name), `${path}/`);
			else found.push(path);
		}
	};
	walk(directory, "");
	return found.sort();
}

/** What `writeGenerated` did. */
export interface WriteReport {
	/** Files created or replaced. */
	readonly written: readonly string[];
	/** Files already byte-identical. */
	readonly unchanged: readonly string[];
	/** Generated files no longer in the manifest, deleted. */
	readonly removed: readonly string[];
	/**
	 * Files in `out` that this tool did not generate. When there are any,
	 * nothing was written or removed: `out` is for generated files only.
	 */
	readonly foreign: readonly string[];
}

/**
 * Write a successful conversion to the manifest's `out` directory and delete
 * generated files the manifest no longer lists.
 *
 * A file in `out` without a generated header is never touched; it is reported
 * in `foreign` and the whole write is skipped.
 *
 * @throws Error when `result` has issues: a partial port is never written.
 */
export function writeGenerated(
	manifest: PortManifest,
	result: ConvertResult,
): WriteReport {
	if (result.issues.length > 0) {
		throw new Error("writeGenerated: the conversion has issues");
	}
	const expected = new Map(result.files.map((file) => [file.path, file]));
	const absolute = (path: string): string =>
		join(manifest.outDir, ...path.split("/"));

	const extras = listOutputFiles(manifest.outDir).filter(
		(path) => !expected.has(path),
	);
	const foreign = extras.filter(
		(path) =>
			parseGenerated(readFileSync(absolute(path), "utf8")) === undefined,
	);
	if (foreign.length > 0) {
		return { written: [], unchanged: [], removed: [], foreign };
	}

	const written: string[] = [];
	const unchanged: string[] = [];
	for (const file of result.files) {
		const target = absolute(file.path);
		if (existsSync(target) && readFileSync(target, "utf8") === file.text) {
			unchanged.push(file.path);
			continue;
		}
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, file.text);
		written.push(file.path);
	}

	for (const path of extras) {
		rmSync(absolute(path));
		// Leave no empty directory behind: only files are part of a port.
		let directory = dirname(absolute(path));
		while (
			directory.startsWith(manifest.outDir) &&
			directory !== manifest.outDir
		) {
			try {
				rmdirSync(directory);
			} catch {
				break;
			}
			directory = dirname(directory);
		}
	}
	return { written, unchanged, removed: extras, foreign: [] };
}
