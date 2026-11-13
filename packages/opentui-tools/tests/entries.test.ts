// Source-condition test. No build required. The resolve hook in tools/ts-resolve.ts is
// active and no `compiled` condition is set, so the `default` condition must hand back the
// TypeScript source.
//
// Every subpath specifier here is a runtime string on purpose. A static import would make
// tsc resolve `types`, which points at an unbuilt `dist/`, and the pre-build typecheck leg
// in CI would fail with TS2307 before anything has been compiled.
import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const PACKAGE = "@underactive/pi-topping-opentui-tools";

/** Every subpath the package exports, in `exports` order. */
const SUBPATHS = ["./port", "./parity"] as const;

// Node's resolver realpaths the workspace symlink out of node_modules, which is also why
// type stripping works here. Compare against the real directory, not the symlinked one.
const packageRoot = realpathSync(fileURLToPath(new URL("..", import.meta.url)));

const manifest = JSON.parse(
	readFileSync(join(packageRoot, "package.json"), "utf8"),
) as {
	exports: Record<string, unknown>;
	bin: Record<string, string>;
	dependencies: Record<string, string>;
};

test("the subpath list matches the exports map exactly", () => {
	assert.deepEqual([...SUBPATHS], Object.keys(manifest.exports));
});

for (const subpath of SUBPATHS) {
	test(`${subpath} resolves to its TypeScript source`, async () => {
		const specifier = `${PACKAGE}/${subpath.slice(2)}`;

		assert.equal(
			realpathSync(fileURLToPath(import.meta.resolve(specifier))),
			join(packageRoot, "src", ...subpath.slice(2).split("/"), "index.ts"),
		);

		const mod: unknown = await import(specifier);
		assert.equal(typeof mod, "object");
		assert.notEqual(mod, null);
	});
}

test("the command is a committed JavaScript launcher, not TypeScript and not build output", () => {
	// Node refuses to strip types under node_modules, so an installed package
	// cannot run a .ts bin; and npm links a bin only if its file exists at
	// install time, which rules out a path into dist/ on a fresh clone.
	assert.deepEqual(manifest.bin, {
		"pi-topping-opentui": "./bin/pi-topping-opentui.js",
	});
	const launcher = readFileSync(
		join(packageRoot, "bin", "pi-topping-opentui.js"),
		"utf8",
	);
	assert.ok(launcher.startsWith("#!/usr/bin/env node\n"));
	assert.match(launcher, /\.\.\/dist\/cli\/index\.js/);
});

test("the printer's TypeScript is pinned exactly, and matches the constant", async () => {
	const { PRINTER_TYPESCRIPT_VERSION } = (await import(`${PACKAGE}/port`)) as {
		PRINTER_TYPESCRIPT_VERSION: string;
	};
	assert.equal(manifest.dependencies.typescript, PRINTER_TYPESCRIPT_VERSION);
});
