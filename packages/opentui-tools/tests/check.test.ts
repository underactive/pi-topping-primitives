// `port --check`: offline it sees a hand edit and a wrong file set; in full it
// also sees a mockup that moved on. Neither mode writes anything.
import assert from "node:assert/strict";
import {
	appendFileSync,
	cpSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
	type CheckResult,
	check,
	convert,
	formatHeader,
	formatProblem,
	type PortManifest,
	parseGenerated,
	parseManifest,
	writeGenerated,
} from "../src/port/index.js";
import {
	FIXTURE,
	FIXTURE_FILES,
	fixtureManifest,
	listTree,
	tempDir,
} from "./support.js";

interface Cleanup {
	after(fn: () => void): void;
}

/** A consumer with its own copy of the mockup, already ported. */
function ported(t: Cleanup): { manifest: PortManifest; source: string } {
	const root = tempDir(t, "check");
	const source = join(root, "mockup", "src");
	cpSync(join(FIXTURE, "src"), source, { recursive: true });
	const consumer = join(root, "consumer");
	mkdirSync(consumer);
	const manifest = parseManifest(
		fixtureManifest({ source: "../mockup/src", parity: "../mockup/parity" }),
		join(consumer, "opentui-port.json"),
	);
	writeGenerated(manifest, convert(manifest));
	return { manifest, source };
}

function kinds(result: CheckResult): string[] {
	return result.problems.map((problem) => `${problem.kind} ${problem.file}`);
}

/** Snapshot of the out directory, to prove a check wrote nothing. */
function contents(manifest: PortManifest): [string, string][] {
	return listTree(manifest.outDir).map((file) => [
		file,
		readFileSync(join(manifest.outDir, file), "utf8"),
	]);
}

test("a fresh port passes both modes", (t) => {
	const { manifest } = ported(t);
	assert.deepEqual(check(manifest, { offline: true }), {
		ok: true,
		mode: "offline",
		expected: FIXTURE_FILES.length,
		problems: [],
	});
	assert.deepEqual(check(manifest), {
		ok: true,
		mode: "full",
		expected: FIXTURE_FILES.length,
		problems: [],
	});
});

test("offline does not need the mockup source", (t) => {
	const { manifest, source } = ported(t);
	rmSync(source, { recursive: true });
	assert.equal(check(manifest, { offline: true }).ok, true);
	const full = check(manifest);
	assert.equal(full.ok, false, "the full check does need it");
	assert.deepEqual(full.problems.map(formatProblem), [
		`${source} is the manifest's "source" directory and does not exist; converting needs the mockup source (an offline check does not)`,
	]);
});

test("a hand-edited file fails offline and in full", (t) => {
	const { manifest } = ported(t);
	const file = join(manifest.outDir, "ui.ts");
	writeFileSync(
		file,
		readFileSync(file, "utf8").replace("flexShrink: 0", "flexShrink: 1"),
	);
	const before = contents(manifest);

	const offline = check(manifest, { offline: true });
	assert.equal(offline.ok, false);
	assert.deepEqual(kinds(offline), ["edited ui.ts"]);
	assert.equal(
		formatProblem(
			offline.problems[0] ?? { kind: "edited", file: "", message: "" },
		),
		"ui.ts was edited by hand: its body no longer matches the hash in its header",
	);
	assert.deepEqual(kinds(check(manifest)), ["edited ui.ts"]);
	assert.deepEqual(contents(manifest), before, "a check writes nothing");
});

test("a single appended byte counts as an edit", (t) => {
	const { manifest } = ported(t);
	appendFileSync(join(manifest.outDir, "data.ts"), "\n");
	assert.deepEqual(kinds(check(manifest, { offline: true })), [
		"edited data.ts",
	]);
});

test("a stale file passes offline and fails in full", (t) => {
	const { manifest, source } = ported(t);
	appendFileSync(join(source, "data.ts"), "export const ADDED = 1;\n");

	assert.equal(
		check(manifest, { offline: true }).ok,
		true,
		"offline cannot see the mockup, so it cannot see that it changed",
	);
	const full = check(manifest);
	assert.equal(full.ok, false);
	assert.deepEqual(kinds(full), ["stale data.ts"]);
	assert.equal(
		full.problems[0]?.message,
		"is stale: data.ts changed after the last port",
	);

	writeGenerated(manifest, convert(manifest));
	assert.equal(check(manifest).ok, true, "running the port again clears it");
});

test("a change of the manifest's theme mapping is stale with an unchanged source", (t) => {
	const { manifest, source } = ported(t);
	// Same mockup bytes; the theme now lives elsewhere, so `./theme` in ui.tsx is
	// no longer the theme and the output would differ.
	cpSync(join(source, "theme.ts"), join(source, "palette.ts"));
	const moved = parseManifest(
		fixtureManifest({
			source: "../mockup/src",
			parity: "../mockup/parity",
			theme: "./palette",
			files: [...FIXTURE_FILES, "theme.ts"],
		}),
		manifest.path,
	);
	const full = check(moved);
	assert.ok(
		full.problems.some(
			(problem) =>
				problem.kind === "stale" &&
				problem.file === "ui.ts" &&
				problem.message ===
					"is stale: ui.tsx is unchanged, but the converter or the manifest now gives different output",
		),
		JSON.stringify(full.problems),
	);
});

test("a missing generated file fails both modes", (t) => {
	const { manifest } = ported(t);
	rmSync(join(manifest.outDir, "widgets", "badge.ts"));
	for (const offline of [true, false]) {
		const result = check(manifest, { offline });
		assert.deepEqual(kinds(result), ["missing widgets/badge.ts"]);
		assert.equal(
			result.problems[0]?.message,
			"is missing; it is generated from widgets/badge.tsx",
		);
	}
});

test("a file the manifest does not generate fails both modes", (t) => {
	const { manifest } = ported(t);
	writeFileSync(join(manifest.outDir, "adapter.ts"), "export {};\n");
	// A leftover from an entry that was removed from the manifest: a valid
	// generated file, but not one this manifest produces.
	const body = "export const old = 1;\n";
	writeFileSync(
		join(manifest.outDir, "widgets", "old.ts"),
		formatHeader("widgets/old.tsx", "0".repeat(64), body) + body,
	);
	for (const offline of [true, false]) {
		assert.deepEqual(kinds(check(manifest, { offline })), [
			"unexpected adapter.ts",
			"unexpected widgets/old.ts",
		]);
	}
});

test("dot files in out are not part of the port", (t) => {
	const { manifest } = ported(t);
	writeFileSync(join(manifest.outDir, ".DS_Store"), "");
	writeFileSync(
		join(manifest.outDir, ".gitattributes"),
		"* linguist-generated\n",
	);
	assert.equal(check(manifest, { offline: true }).ok, true);
});

test("a file replaced by hand has no header", (t) => {
	const { manifest } = ported(t);
	writeFileSync(join(manifest.outDir, "data.ts"), "export const ROWS = [];\n");
	const result = check(manifest, { offline: true });
	assert.deepEqual(kinds(result), ["not-generated data.ts"]);
});

test("a generated file copied over another names the wrong source", (t) => {
	const { manifest } = ported(t);
	cpSync(join(manifest.outDir, "data.ts"), join(manifest.outDir, "ui.ts"));
	const result = check(manifest, { offline: true });
	assert.deepEqual(kinds(result), ["wrong-source ui.ts"]);
	assert.equal(
		result.problems[0]?.message,
		"says it was generated from data.ts, but the manifest generates it from ui.tsx",
	);
});

test("an edit that also forges the body hash passes offline and fails in full", (t) => {
	const { manifest } = ported(t);
	const file = join(manifest.outDir, "data.ts");
	const parsed = parseGenerated(readFileSync(file, "utf8"));
	assert.ok(parsed);
	const body = parsed.body.replace("Alpha", "Omega");
	writeFileSync(
		file,
		formatHeader(parsed.header.source, parsed.header.sourceHash, body) + body,
	);
	assert.equal(check(manifest, { offline: true }).ok, true);
	assert.deepEqual(kinds(check(manifest)), ["stale data.ts"]);
});

test("a mockup that no longer converts fails the full check with its file:line", (t) => {
	const { manifest, source } = ported(t);
	appendFileSync(
		join(source, "widgets", "badge.tsx"),
		"export const Field = () => <input />;\n",
	);
	const full = check(manifest);
	assert.equal(full.ok, false);
	assert.deepEqual(full.problems.map(formatProblem), [
		"widgets/badge.tsx:20 unsupported intrinsic <input>",
	]);
	assert.equal(full.problems[0]?.kind, "unconvertible");
});

test("with no out directory every file is missing", (t) => {
	const { manifest } = ported(t);
	rmSync(manifest.outDir, { recursive: true });
	const result = check(manifest, { offline: true });
	assert.equal(result.problems.length, FIXTURE_FILES.length);
	assert.ok(result.problems.every((problem) => problem.kind === "missing"));
});
