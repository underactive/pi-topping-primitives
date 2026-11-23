// The manifest schema: defaults, path resolution, and a problem list that names
// every mistake at once.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
	isManifestError,
	loadManifest,
	ManifestError,
	outputPathFor,
	parseManifest,
} from "../src/port/index.js";
import { tempDir, writeManifest } from "./support.js";

const AT = resolve("/repo/consumer/opentui-port.json");

/** The contract's example manifest, verbatim. */
const EXAMPLE = {
	source: "../pi-topping-mockups/src",
	out: "src/ui/generated",
	files: [
		"ui.tsx",
		"dialogs.tsx",
		"topping/pi.ts",
		"topping/data.ts",
		"topping/settings-dialog.tsx",
		"topping/setup-dialog.tsx",
	],
	theme: "./theme",
	dataModules: ["topping/data"],
	entries: [],
	parity: "../pi-topping-mockups/parity",
	cases: ["topping-settings", "topping-setup"],
};

function problems(value: unknown): readonly string[] {
	try {
		parseManifest(value, AT);
	} catch (error) {
		assert.ok(isManifestError(error), String(error));
		return error.problems;
	}
	return [];
}

test("the contract's example parses, with paths resolved against the manifest", () => {
	const manifest = parseManifest(EXAMPLE, AT);
	assert.equal(manifest.path, AT);
	assert.equal(manifest.root, resolve("/repo/consumer"));
	assert.equal(manifest.sourceDir, resolve("/repo/pi-topping-mockups/src"));
	assert.equal(manifest.outDir, resolve("/repo/consumer/src/ui/generated"));
	assert.equal(manifest.parityDir, resolve("/repo/pi-topping-mockups/parity"));
	assert.equal(manifest.theme, "theme");
	assert.deepEqual(manifest.dataModules, ["topping/data.ts"]);
	assert.deepEqual(manifest.entries, []);
	assert.deepEqual(manifest.cases, ["topping-settings", "topping-setup"]);
	assert.deepEqual(
		manifest.files,
		[...EXAMPLE.files].sort(),
		"files are sorted, so listing order cannot change a port",
	);
});

test("optional fields default: theme, dataModules, entries, parity, cases", () => {
	const manifest = parseManifest(
		{ source: "../mock/src", out: "gen", files: ["a.tsx"] },
		AT,
	);
	assert.equal(manifest.theme, "theme");
	assert.deepEqual(manifest.dataModules, []);
	assert.deepEqual(manifest.entries, []);
	assert.deepEqual(manifest.cases, []);
	assert.equal(
		manifest.parityDir,
		resolve("/repo/mock/parity"),
		"parity defaults to <source>/../parity",
	);
});

test("the result is frozen", () => {
	const manifest = parseManifest(EXAMPLE, AT);
	assert.ok(Object.isFrozen(manifest));
	assert.ok(Object.isFrozen(manifest.files));
	assert.ok(Object.isFrozen(manifest.cases));
});

test("x.tsx maps to x.ts and x.ts to itself", () => {
	assert.equal(outputPathFor("topping/a.tsx"), "topping/a.ts");
	assert.equal(outputPathFor("topping/a.ts"), "topping/a.ts");
});

test("every problem is reported at once, each naming its field", () => {
	assert.deepEqual(
		problems({
			source: "",
			files: ["a.tsx", "a.ts", "../up.ts", "b.js", "types.d.ts", "/abs.ts"],
			theme: 3,
			dataModules: ["missing", "a"],
			entries: ["nope.tsx"],
			cases: ["bad/name"],
			extra: true,
		}),
		[
			'unknown key "extra"',
			'"source" must be a non-empty string',
			'"out" must be a non-empty string',
			'"files": "a.tsx" and "a.ts" would both be written to "a.ts"',
			'"files": "../up.ts" must be a .ts or .tsx path relative to "source", written with "/" and without "." or ".." segments',
			'"files": "b.js" must be a .ts or .tsx path relative to "source", written with "/" and without "." or ".." segments',
			'"files": "types.d.ts" must be a .ts or .tsx path relative to "source", written with "/" and without "." or ".." segments',
			'"files": "/abs.ts" must be a .ts or .tsx path relative to "source", written with "/" and without "." or ".." segments',
			'"theme" must be a module path relative to "source", such as "./theme"',
			'"dataModules": "missing" is not in "files" (expected "missing.ts")',
			'"entries": "nope.tsx" is not in "files"',
			'"cases": "bad/name" must be a case name, the basename of parity/cases/<name>.json',
		],
	);
});

test("files is required and may not be empty", () => {
	assert.deepEqual(problems({ source: "s", out: "o" }), [
		'"files" must list at least one file',
	]);
	assert.deepEqual(problems({ source: "s", out: "o", files: [] }), [
		'"files" must list at least one file',
	]);
	assert.deepEqual(problems({ source: "s", out: "o", files: "a.tsx" }), [
		'"files" must be an array of strings',
	]);
});

test("a duplicate entry is a problem, not a silent merge", () => {
	assert.deepEqual(
		problems({ source: "s", out: "o", files: ["a.tsx", "a.tsx"] }),
		['"files" lists "a.tsx" twice'],
	);
});

test("the theme module may not be listed in files", () => {
	assert.deepEqual(
		problems({ source: "s", out: "o", files: ["a.tsx", "theme.ts"] }),
		[
			'"files": "theme.ts" is the theme module; it is never emitted, so remove it from "files"',
		],
	);
	assert.deepEqual(
		problems({
			source: "s",
			out: "o",
			files: ["a.tsx", "look/palette.ts"],
			theme: "./look/palette.ts",
		}),
		[
			'"files": "look/palette.ts" is the theme module; it is never emitted, so remove it from "files"',
		],
	);
});

test("a data module must be a listed .ts file", () => {
	assert.deepEqual(
		problems({
			source: "s",
			out: "o",
			files: ["panel.tsx", "kit/index.ts"],
			dataModules: ["panel", "./kit"],
		}),
		['"dataModules": "panel" is a .tsx file; a data module holds no JSX'],
	);
	assert.deepEqual(
		parseManifest(
			{
				source: "s",
				out: "o",
				files: ["kit/index.ts", "data.ts"],
				dataModules: ["./kit", "data.ts"],
			},
			AT,
		).dataModules,
		["data.ts", "kit/index.ts"],
	);
});

test("out must be its own directory, below the manifest", () => {
	const separate =
		'"out" and "source" must be separate directories: "out" holds generated files only';
	const below =
		'"out" must be a directory below the manifest, not the manifest\'s own directory or a parent of it';
	assert.deepEqual(problems({ source: "s", out: "s", files: ["a.ts"] }), [
		separate,
	]);
	assert.deepEqual(problems({ source: "s", out: "s/gen", files: ["a.ts"] }), [
		separate,
	]);
	assert.deepEqual(problems({ source: "s/src", out: "s", files: ["a.ts"] }), [
		separate,
	]);
	assert.deepEqual(problems({ source: "../s", out: ".", files: ["a.ts"] }), [
		below,
	]);
	assert.deepEqual(problems({ source: "s", out: "..", files: ["a.ts"] }), [
		separate,
	]);
	assert.deepEqual(
		problems({ source: "../s", out: "../..", files: ["a.ts"] }),
		[separate],
	);
});

test("a manifest that is not an object is refused", () => {
	assert.deepEqual(problems([]), ["the manifest must be a JSON object"]);
	assert.deepEqual(problems(null), ["the manifest must be a JSON object"]);
});

test("loadManifest reads a file and reports a missing or broken one", (t) => {
	const directory = tempDir(t, "manifest");
	const path = writeManifest(directory, EXAMPLE);
	assert.equal(loadManifest(path).outDir, join(directory, "src/ui/generated"));

	assert.throws(
		() => loadManifest(join(directory, "absent.json")),
		(error: unknown) =>
			isManifestError(error) &&
			/cannot read the manifest/.test(error.problems[0] ?? ""),
	);
	const broken = join(directory, "broken.json");
	writeFileSync(broken, "{ not json");
	assert.throws(
		() => loadManifest(broken),
		(error: unknown) =>
			isManifestError(error) &&
			/^not valid JSON: /.test(error.problems[0] ?? ""),
	);
});

test("isManifestError recognises the error by shape, not by class identity", () => {
	const error = new ManifestError("/x/opentui-port.json", ["a", "b"]);
	assert.ok(isManifestError(error));
	assert.equal(error.message, "/x/opentui-port.json:\n  a\n  b");
	// What a second copy of the package would throw.
	const foreign = Object.assign(new Error("m"), {
		name: "ManifestError",
		problems: ["a"],
	});
	assert.ok(isManifestError(foreign));
	assert.ok(!isManifestError(new Error("ManifestError")));
});
