// Shared by the source tests and the compiled-condition tests, so it imports
// nothing from the package itself: only paths, the fixture, and a way to stand
// up a throwaway consumer repository.
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** This package's directory. */
export const PACKAGE_ROOT = realpathSync(
	fileURLToPath(new URL("..", import.meta.url)),
);

/** The workspace root, whose `node_modules` holds every installed dependency. */
export const WORKSPACE_ROOT = join(PACKAGE_ROOT, "..", "..");

/** The runtime package's directory in this workspace. */
export const RUNTIME_ROOT = join(PACKAGE_ROOT, "..", "opentui");

/** A small mockup: source, a parity case and a golden from real OpenTUI. */
export const FIXTURE = join(PACKAGE_ROOT, "tests", "fixtures", "mockup");

/** Every file of the fixture mockup the manifest lists; `theme.ts` is mapped. */
export const FIXTURE_FILES: readonly string[] = [
	"counter.tsx",
	"data.ts",
	"ui.tsx",
	"widgets/badge.tsx",
	"widgets/index.ts",
];

/** The manifest's `out`, as a consumer would choose it. */
export const OUT = "src/ui/generated";

/** Anything with node:test's `after`, so a temp directory cleans itself up. */
interface Cleanup {
	after(fn: () => void): void;
}

/** A fresh directory that is removed when the test ends. */
export function tempDir(t: Cleanup, label: string): string {
	// realpath: macOS hands out /var/... which is a link to /private/var/...
	const directory = realpathSync(
		mkdtempSync(join(tmpdir(), `opentui-tools-${label}-`)),
	);
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	return directory;
}

/** The raw manifest for the fixture, as it would sit in a consumer. */
export function fixtureManifest(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		source: join(FIXTURE, "src"),
		out: OUT,
		files: [...FIXTURE_FILES],
		theme: "./theme",
		dataModules: ["data"],
		entries: [],
		parity: join(FIXTURE, "parity"),
		cases: ["counter"],
		...overrides,
	};
}

/** Write `opentui-port.json` into `directory` and return its path. */
export function writeManifest(
	directory: string,
	manifest: Record<string, unknown> = fixtureManifest(),
): string {
	const path = join(directory, "opentui-port.json");
	writeFileSync(path, `${JSON.stringify(manifest, null, "\t")}\n`);
	return path;
}

/**
 * Where the workspace's copy of `name` is installed. A scope alone, such as
 * `@types`, names the scope directory.
 */
export function installedPackage(name: string): string {
	const directory = join(WORKSPACE_ROOT, "node_modules", ...name.split("/"));
	if (!existsSync(directory)) {
		throw new Error(`${name} is not installed in ${WORKSPACE_ROOT}`);
	}
	return directory;
}

/** Link `target` into `consumer/node_modules` under `name`. */
export function linkDependency(
	consumer: string,
	name: string,
	target: string,
): void {
	const link = join(consumer, "node_modules", ...name.split("/"));
	mkdirSync(dirname(link), { recursive: true });
	symlinkSync(target, link, "junction");
}

/**
 * Give `consumer` what generated code imports, as links into this workspace:
 * React, the runtime package (its source) and the type packages a typecheck
 * needs. Node follows the links to real paths, so there is one copy of each.
 */
export function linkWorkspaceRuntime(consumer: string): void {
	writeFileSync(
		join(consumer, "package.json"),
		`${JSON.stringify({ name: "consumer", private: true, type: "module" })}\n`,
	);
	linkDependency(consumer, "react", installedPackage("react"));
	linkDependency(consumer, "@underactive/pi-topping-opentui", RUNTIME_ROOT);
	linkDependency(consumer, "@types", installedPackage("@types"));
}

/** Every file under `directory`, relative, `/`-separated, sorted. */
export function listTree(directory: string): string[] {
	const found: string[] = [];
	const walk = (current: string, prefix: string): void => {
		for (const entry of readdirSync(current, { withFileTypes: true })) {
			const path = `${prefix}${entry.name}`;
			if (entry.isDirectory()) walk(join(current, entry.name), `${path}/`);
			else found.push(path);
		}
	};
	walk(directory, "");
	return found.sort();
}

/** The committed snapshot of one generated file. */
export function snapshotPath(generated: string): string {
	return join(FIXTURE, "expected", ...`${generated}.snap`.split("/"));
}

/** Every committed snapshot, keyed by generated path. */
export function readSnapshots(): Map<string, string> {
	const root = join(FIXTURE, "expected");
	return new Map(
		listTree(root).map((file) => [
			file.replace(/\.snap$/, ""),
			readFileSync(join(root, ...file.split("/")), "utf8"),
		]),
	);
}
