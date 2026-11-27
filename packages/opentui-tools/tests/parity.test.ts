// The runner against the real runtime: the converted fixture, mounted by
// `mountOpenTui`, must reproduce frames captured from real OpenTUI.
//
// The golden in tests/fixtures/mockup/parity/golden was captured with
// @opentui/core 0.8.3 under bun, by the same procedure as the mockup
// repository's generator. It is not produced by anything in this workspace.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import {
	diffFrames,
	formatDiff,
	loadCase,
	loadFrames,
	type ParityCase,
	runCase,
} from "../src/parity/index.js";
import {
	convert,
	type PortManifest,
	parseManifest,
	writeGenerated,
} from "../src/port/index.js";
import {
	FIXTURE,
	FIXTURE_FILES,
	fixtureManifest,
	linkWorkspaceRuntime,
	OUT,
	RUNTIME_ROOT,
	tempDir,
} from "./support.js";

const CASE = join(FIXTURE, "parity", "cases", "counter.json");
const GOLDEN = join(FIXTURE, "parity", "golden", "counter.json");

interface Cleanup {
	after(fn: () => void): void;
}

/** A consumer holding the ported fixture, with the workspace runtime linked. */
function consumer(t: Cleanup): PortManifest {
	const directory = tempDir(t, "parity");
	linkWorkspaceRuntime(directory);
	const manifest = parseManifest(
		fixtureManifest(),
		join(directory, "opentui-port.json"),
	);
	writeGenerated(manifest, convert(manifest));
	return manifest;
}

test("the converted fixture matches the OpenTUI golden cell for cell", async (t) => {
	const manifest = consumer(t);
	const realNow = Date.now;
	const realRandom = Math.random;

	const frames = await runCase(manifest.outDir, CASE);
	const diff = diffFrames(loadFrames(GOLDEN), frames);
	assert.equal(diff.equal, true, formatDiff(diff));
	assert.equal(frames.length, 7);

	const rows = (index: number): string[] =>
		(frames[index]?.chars ?? "").split("\n");
	// The pinned clock, read in the pinned zone.
	assert.match(rows(0)[3] ?? "", /clock 17:28:40/);
	// Two key sequences in one write were split: the cursor moved and the count rose.
	assert.match(rows(2)[2] ?? "", /count 4 /);
	assert.match(rows(2)[6] ?? "", /› Gamma/);
	// The 40 ms timer fired inside the step's wait.
	assert.match(rows(4)[2] ?? "", /count 14 /);
	// A lone escape reached the component although pi-tui holds it on a timer.
	assert.match(rows(6).join("\n"), /closed at 14/);

	assert.equal(Date.now, realNow, "the clock is put back");
	assert.equal(Math.random, realRandom, "the generator is put back");
});

test("the mouse fixture matches frames captured from real OpenTUI", async (t) => {
	const directory = tempDir(t, "mouse-parity");
	linkWorkspaceRuntime(directory);
	const manifest = parseManifest(
		fixtureManifest({
			files: [...FIXTURE_FILES, "mouse.tsx"],
			cases: ["mouse"],
		}),
		join(directory, "opentui-port.json"),
	);
	writeGenerated(manifest, convert(manifest));
	const frames = await runCase(
		manifest.outDir,
		join(FIXTURE, "parity", "cases", "mouse.json"),
	);
	const golden = loadFrames(join(FIXTURE, "parity", "golden", "mouse.json"));
	const diff = diffFrames(golden, frames);
	assert.equal(diff.equal, true, formatDiff(diff));
	assert.match(frames[0]?.chars ?? "", /count 0/);
	assert.match(frames[1]?.chars ?? "", /count 1/);
	assert.equal(frames[2]?.chars, frames[1]?.chars);
	assert.match(frames[3]?.chars ?? "", /count 11/);
	assert.match(frames[4]?.chars ?? "", /count 1/);
	assert.equal(frames[5]?.chars, frames[4]?.chars);
	assert.equal(frames[6]?.chars, frames[5]?.chars);
});

test("the source leg loads the runtime's TypeScript source, never its build output", (t) => {
	// CI runs these tests before anything is built, so they must not need dist/.
	const manifest = consumer(t);
	const resolved = createRequire(join(manifest.outDir, "counter.ts")).resolve(
		"@underactive/pi-topping-opentui/host",
	);
	assert.equal(resolved, join(RUNTIME_ROOT, "src", "host", "index.ts"));
});

test("a case object runs the same as a case file", async (t) => {
	// A second consumer is a second set of module URLs, so the fixture's
	// load-time random draw happens again, from the same seed.
	const manifest = consumer(t);
	const frames = await runCase(manifest.outDir, loadCase(CASE));
	assert.equal(diffFrames(loadFrames(GOLDEN), frames).equal, true);
});

test("a case that names a missing module says how to fix it", async (t) => {
	const manifest = consumer(t);
	await assert.rejects(
		runCase(manifest.outDir, { ...loadCase(CASE), module: "absent" }),
		/no generated module absent\.ts in .*: add its source to the manifest's "files" and run the port/,
	);
});

test("a case that names a missing export says which", async (t) => {
	const manifest = consumer(t);
	await assert.rejects(
		runCase(manifest.outDir, { ...loadCase(CASE), export: "Missing" }),
		/counter\.ts has no export "Missing" \(case counter\)/,
	);
	await assert.rejects(
		runCase(manifest.outDir, {
			...loadCase(CASE),
			props: { rows: { import: ["data", "NOPE"] } },
		}),
		/data\.ts has no export "NOPE" \(prop "rows" of case counter\)/,
	);
});

/**
 * A consumer whose generated directory holds one hand-written module in the
 * converter's output shape: a component that can be made to throw three ways.
 */
function brokenConsumer(t: Cleanup): { outDir: string; steps: ParityCase } {
	const directory = tempDir(t, "broken");
	linkWorkspaceRuntime(directory);
	const outDir = join(directory, OUT);
	mkdirSync(outDir, { recursive: true });
	writeFileSync(
		join(outDir, "boom.ts"),
		[
			'import { createElement as __h, useState } from "react";',
			'import { useKeyboard } from "@underactive/pi-topping-opentui/react";',
			"export function Boom() {",
			"\tconst [broken, setBroken] = useState(false);",
			"\tuseKeyboard((key) => {",
			'\t\tif (key.name === "x") throw new Error("the x handler exploded");',
			'\t\tif (key.name === "escape") throw new Error("the escape handler exploded");',
			'\t\tif (key.name === "r") setBroken(true);',
			"\t});",
			'\tif (broken) throw new Error("the render exploded");',
			'\treturn __h("text", { onMouseDown: () => { throw new Error("the mouse handler exploded"); } }, "ok");',
			"}",
			"",
		].join("\n"),
	);
	return {
		outDir,
		steps: {
			name: "boom",
			module: "boom",
			export: "Boom",
			width: 10,
			height: 2,
			props: {},
			steps: [["initial", ""]],
		},
	};
}

test("a key handler that throws fails the run, naming the case and the step", async (t) => {
	const { outDir, steps } = brokenConsumer(t);
	await assert.rejects(
		runCase(outDir, {
			...steps,
			steps: [
				["initial", ""],
				["press x", "x"],
			],
		}),
		(error: unknown) => {
			assert.ok(error instanceof Error);
			assert.equal(
				error.message,
				'case boom: step "press x" failed: the x handler exploded',
			);
			assert.ok(
				error.cause instanceof Error,
				"the original error is the cause",
			);
			return true;
		},
	);
});

test("a mouse handler error names the case and step and preserves its cause", async (t) => {
	const { outDir, steps } = brokenConsumer(t);
	await assert.rejects(
		runCase(outDir, {
			...steps,
			steps: [
				["initial", ""],
				["mouse press", "\u001b[<0;5;2M"],
			],
		}),
		(error: unknown) => {
			assert.ok(error instanceof Error);
			assert.equal(
				error.message,
				'case boom: step "mouse press" failed: the mouse handler exploded',
			);
			assert.ok(error.cause instanceof Error);
			return true;
		},
	);
});

test("a handler that throws on a key the buffer releases late still fails the step", async (t) => {
	// pi-tui delivers a lone escape from a timer. Without care that would be an
	// uncaught exception in the process, not a failed step.
	const { outDir, steps } = brokenConsumer(t);
	await assert.rejects(
		runCase(outDir, {
			...steps,
			steps: [
				["initial", ""],
				["esc", "\u001b"],
			],
		}),
		/^Error: case boom: step "esc" failed: the escape handler exploded$/,
	);
});

test("a component that throws while rendering fails the run instead of yielding a blank frame", async (t) => {
	const { outDir, steps } = brokenConsumer(t);
	await assert.rejects(
		runCase(outDir, {
			...steps,
			steps: [
				["initial", ""],
				["break it", "r"],
			],
		}),
		/^Error: case boom: step "break it" failed: .*the render exploded/,
	);
	// The same module still renders when nothing breaks it.
	const frames = await runCase(outDir, steps);
	assert.match(frames[0]?.chars ?? "", /ok/);
});

test("without the runtime installed next to the generated files the error says so", async (t) => {
	const directory = tempDir(t, "bare");
	const manifest = parseManifest(
		fixtureManifest(),
		join(directory, "opentui-port.json"),
	);
	writeGenerated(manifest, convert(manifest));
	await assert.rejects(
		runCase(manifest.outDir, CASE),
		/cannot resolve "react" from .*: the repository that holds the generated files must have @underactive\/pi-topping-opentui installed/,
	);
});
