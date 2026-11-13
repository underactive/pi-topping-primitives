// Compiled-condition test. Run with `node -C compiled --test`. Deliberately loads no resolve
// hook and no `--import`, because this is what a plain consumer does.
//
// The static imports below are load-bearing twice over:
//   - at runtime they prove the `compiled` condition and the emitted dist files agree;
//   - under `npm run typecheck:exports` they make tsc read every dist/*.d.ts through the
//     `types` condition, so a declaration that disagrees with its neighbour fails.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type * as runtimeHost from "@underactive/pi-topping-opentui/host";
import type * as runtimeTheme from "@underactive/pi-topping-opentui/theme";
import * as parityNs from "@underactive/pi-topping-opentui-tools/parity";
import * as portNs from "@underactive/pi-topping-opentui-tools/port";

const packageRoot = fileURLToPath(new URL("../..", import.meta.url));

/** Every subpath this file imports statically. Must equal `Object.keys(pkg.exports)`. */
const SUBPATHS = ["./port", "./parity"] as const;

/** The statically imported namespaces, keyed by subpath. */
const NAMESPACES: Record<string, Record<string, unknown>> = {
	"./port": portNs as unknown as Record<string, unknown>,
	"./parity": parityNs as unknown as Record<string, unknown>,
};

const manifest = JSON.parse(
	readFileSync(join(packageRoot, "package.json"), "utf8"),
) as {
	name: string;
	exports: Record<string, unknown>;
};

// ── The contract with the runtime package, held at compile time ────────────
//
// The parity runner loads the runtime from the consumer at run time and so
// cannot import its types. These lines are checked by `typecheck:exports`
// against the runtime's real declarations: if the runtime renames what the
// runner calls, this file stops compiling.
type Assignable<From, To> = From extends To ? true : false;
const HOST_CONTRACT: Assignable<typeof runtimeHost, parityNs.ParityHostModule> =
	true;
const THEME_CONTRACT: Assignable<
	Pick<typeof runtimeTheme, "theme" | "MOCKUP_PALETTE">,
	parityNs.ParityThemeModule
> = true;
const MOUNT_OPTIONS_CONTRACT: Assignable<
	"width" | "height" | "theme" | "onCommit",
	keyof runtimeHost.MountOptions
> = true;
const CELL_CONTRACT: Assignable<runtimeHost.Cell, parityNs.FrameCell> = true;
const PALETTE_CONTRACT: Assignable<
	typeof runtimeTheme.MOCKUP_PALETTE,
	runtimeHost.MountOptions["theme"]
> = true;

test("the runtime's declarations satisfy what the parity runner assumes", () => {
	// The assertions are the type annotations above; this keeps them referenced.
	assert.deepEqual(
		[
			HOST_CONTRACT,
			THEME_CONTRACT,
			MOUNT_OPTIONS_CONTRACT,
			CELL_CONTRACT,
			PALETTE_CONTRACT,
		],
		[true, true, true, true, true],
	);
});

/**
 * Throws unless `value` and everything reachable from it is frozen.
 *
 * Functions are skipped on purpose: a frozen function is not the idiom, and requiring
 * it would reject every exported helper.
 * `Reflect.ownKeys` is used rather than `Object.entries` so a non-enumerable or
 * symbol-keyed property cannot hide mutable state.
 */
function assertDeepFrozen(
	value: unknown,
	path: string,
	seen: WeakSet<object>,
): void {
	if (value === null || typeof value !== "object") return;
	if (seen.has(value)) return;
	seen.add(value);
	assert.ok(
		Object.isFrozen(value),
		`${path} is exported but not frozen: two copies of this package in one process must be harmless`,
	);
	for (const key of Reflect.ownKeys(value)) {
		assertDeepFrozen(
			(value as Record<PropertyKey, unknown>)[key],
			`${path}.${String(key)}`,
			seen,
		);
	}
}

test("the static import list matches the exports map exactly", () => {
	assert.deepEqual(
		[...SUBPATHS].sort(),
		Object.keys(manifest.exports).sort(),
		"update the static imports, SUBPATHS and NAMESPACES together with package.json exports",
	);
});

/** Newest mtime of any `.ts` file under `dir`. */
function newestSourceMtime(dir: string): number {
	let newest = 0;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			newest = Math.max(newest, newestSourceMtime(path));
		} else if (entry.isFile() && entry.name.endsWith(".ts")) {
			newest = Math.max(newest, statSync(path).mtimeMs);
		}
	}
	return newest;
}

// This file reads `dist/`, and nothing in it builds. Without this guard a source change
// that was never compiled makes every other assertion here certify stale output, which is
// a silent pass rather than a failure. `npm test` builds first; a bare `npm run test:exports`
// does not, and this is what catches that.
test("dist is newer than every source file", () => {
	const sourceMtime = newestSourceMtime(join(packageRoot, "src"));
	for (const file of [
		...SUBPATHS.map((subpath) => join(subpath.slice(2), "index.js")),
		join("cli", "index.js"),
		join("parity", "child.js"),
	]) {
		assert.ok(
			statSync(join(packageRoot, "dist", file)).mtimeMs >= sourceMtime,
			`dist/${file}: dist is older than src, so this run would certify stale output; run \`npm run build\` first`,
		);
	}
});

for (const subpath of SUBPATHS) {
	const namespace = NAMESPACES[subpath] ?? {};
	const distDir = join(packageRoot, "dist", ...subpath.slice(2).split("/"));

	test(`${subpath} resolves to dist and ships declarations`, () => {
		assert.equal(
			fileURLToPath(
				import.meta.resolve(`${manifest.name}/${subpath.slice(2)}`),
			),
			join(distDir, "index.js"),
			"run with -C compiled: a src/*.ts answer means the condition never reached the resolver",
		);
		assert.ok(
			existsSync(join(distDir, "index.d.ts")),
			`${subpath} must emit declarations`,
		);
	});

	test(`${subpath} exposes the same names in a second module instance`, async () => {
		const second = (await import(
			`${pathToFileURL(join(distDir, "index.js")).href}?copy=2`
		)) as Record<string, unknown>;
		// The query string is what forces a second module record. Without this assertion a
		// runtime that collapsed both specifiers onto one instance would satisfy the key
		// comparison and prove nothing, which is the whole failure mode this test exists for.
		assert.notStrictEqual(
			second,
			namespace,
			"?copy=2 must yield a distinct module instance, not the cached one",
		);
		assert.deepEqual(Object.keys(second).sort(), Object.keys(namespace).sort());
	});

	test(`${subpath} exports no shared mutable state`, () => {
		const seen = new WeakSet<object>();
		for (const [key, value] of Object.entries(namespace)) {
			assertDeepFrozen(value, `${subpath}.${key}`, seen);
		}
	});
}

test("the port and parity subpaths export their documented entry points", () => {
	for (const name of ["convert", "check", "loadManifest", "writeGenerated"]) {
		assert.equal(typeof NAMESPACES["./port"]?.[name], "function", name);
	}
	for (const name of [
		"runCase",
		"runCaseInChild",
		"diffFrames",
		"formatDiff",
	]) {
		assert.equal(typeof NAMESPACES["./parity"]?.[name], "function", name);
	}
});
