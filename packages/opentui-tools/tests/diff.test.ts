// The differ, the frame format and the case schema: the parts of parity that
// need no renderer.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
	defaultNodeArguments,
	diffFrames,
	FIXED_TIME,
	formatDiff,
	frameFromCells,
	installDeterminism,
	loadCase,
	loadFrames,
	parseCase,
	parseFrames,
	serializeFrames,
} from "../src/parity/index.js";
import { FIXTURE, tempDir } from "./support.js";

const STYLE = "#ffffff/#000000/0";

/** A frame a test may change cell by cell. Assignable to `Frame`. */
interface EditableFrame {
	label: string;
	chars: string;
	colors: string[][];
}

/** A frame from rows of text, every cell the same style. */
function frame(label: string, rows: string[], style = STYLE): EditableFrame {
	return {
		label,
		chars: rows.join("\n"),
		colors: rows.map((row) => Array.from(row, () => style)),
	};
}

/** Set one cell's style, failing loudly if the cell is not there. */
function paint(
	target: EditableFrame | undefined,
	row: number,
	column: number,
	style: string,
): void {
	const cells = target?.colors[row];
	assert.ok(cells !== undefined && column < cells.length, "no such cell");
	cells[column] = style;
}

test("equal frame lists are equal", () => {
	const frames = [frame("a", ["ab", "cd"]), frame("b", ["ef", "gh"])];
	const diff = diffFrames(frames, structuredClone(frames));
	assert.equal(diff.equal, true);
	assert.deepEqual(diff.frames, [
		{ index: 0, label: "a", charRows: 0, styleCells: 0 },
		{ index: 1, label: "b", charRows: 0, styleCells: 0 },
	]);
	assert.deepEqual(diff.samples, []);
});

test("one trailing line break in chars is not a row", () => {
	// OpenTUI's captureCharFrame ends with a line break; the runtime's does not.
	const golden = frame("a", ["ab", "cd"]);
	const withBreak = { ...golden, chars: `${golden.chars}\n` };
	assert.equal(diffFrames([withBreak], [golden]).equal, true);
	assert.equal(diffFrames([golden], [withBreak]).equal, true);
	// Two are one too many: the second is a real, empty row.
	const twoBreaks = { ...golden, chars: `${golden.chars}\n\n` };
	assert.equal(diffFrames([twoBreaks], [golden]).charRows, 1);
});

test("differing character rows are counted per frame, by row", () => {
	const golden = [frame("a", ["abc", "def", "ghi"]), frame("b", ["abc"])];
	const actual = [frame("a", ["abc", "dXf", "gXX"]), frame("b", ["abc"])];
	const diff = diffFrames(golden, actual);
	assert.equal(diff.equal, false);
	assert.deepEqual(
		diff.frames.map((entry) => [entry.charRows, entry.styleCells]),
		[
			[2, 0],
			[0, 0],
		],
	);
	assert.equal(diff.charRows, 2);
	assert.deepEqual(diff.samples[0], {
		frame: 0,
		label: "a",
		kind: "chars",
		row: 1,
		column: 1,
		golden: "def",
		actual: "dXf",
	});
});

test("differing style cells are counted per frame, by cell", () => {
	const golden = [frame("a", ["abc", "def"])];
	const actual = structuredClone(golden);
	paint(actual[0], 0, 2, "#ff0000/#000000/0");
	paint(actual[0], 1, 0, "#ffffff/#000000/1");
	paint(actual[0], 1, 1, "#ffffff/null/0");
	const diff = diffFrames(golden, actual);
	assert.equal(diff.equal, false);
	assert.equal(diff.charRows, 0);
	assert.equal(diff.styleCells, 3);
	assert.deepEqual(diff.frames, [
		{ index: 0, label: "a", charRows: 0, styleCells: 3 },
	]);
	assert.deepEqual(diff.samples[0], {
		frame: 0,
		label: "a",
		kind: "style",
		row: 0,
		column: 2,
		golden: STYLE,
		actual: "#ff0000/#000000/0",
	});
});

test("a missing colour written as an empty string equals one written null", () => {
	// The first capture script joined `null` into "", the format since says
	// "null". An old file must still compare, in either direction.
	const current = [frame("a", ["abcd"])];
	paint(current[0], 0, 0, "null/#0f0f14/0");
	paint(current[0], 0, 1, "#c0caf5/null/1");
	paint(current[0], 0, 2, "null/null/3");
	const old = structuredClone(current);
	paint(old[0], 0, 0, "/#0f0f14/0");
	paint(old[0], 0, 1, "#c0caf5//1");
	paint(old[0], 0, 2, "//3");
	assert.equal(diffFrames(old, current).equal, true);
	assert.equal(diffFrames(current, old).equal, true);

	// Only the spelling of "no colour" is forgiven, nothing next to it.
	paint(old[0], 0, 0, "/#0f0f14/1");
	paint(old[0], 0, 1, "#c0caf5/#000000/1");
	paint(old[0], 0, 2, "/#000000/3");
	const diff = diffFrames(old, current);
	assert.equal(diff.styleCells, 3);
	assert.deepEqual(
		diff.samples.map((sample) => [sample.column, sample.golden, sample.actual]),
		[
			[0, "/#0f0f14/1", "null/#0f0f14/0"],
			[1, "#c0caf5/#000000/1", "#c0caf5/null/1"],
			[2, "/#000000/3", "null/null/3"],
		],
	);
});

test("a row or a cell only one side has counts as differing", () => {
	const diff = diffFrames([frame("a", ["abc", "def"])], [frame("a", ["ab"])]);
	assert.equal(diff.charRows, 2, "the short row and the missing row");
	assert.equal(
		diff.styleCells,
		4,
		"one missing cell and three in the missing row",
	);
});

test("a frame only one side has, or another label, is a difference", () => {
	const one = [frame("a", ["x"])];
	const two = [frame("a", ["x"]), frame("b", ["y"])];

	const missing = diffFrames(two, one);
	assert.equal(missing.equal, false);
	assert.equal(missing.frames[1]?.note, "not rendered");
	assert.equal(missing.frames[1]?.charRows, 1);
	assert.equal(missing.frames[1]?.styleCells, 1);

	const extra = diffFrames(one, two);
	assert.equal(extra.frames[1]?.note, "not in the golden");

	const relabelled = diffFrames(one, [frame("renamed", ["x"])]);
	assert.equal(relabelled.equal, false, "same cells, but another script");
	assert.equal(
		relabelled.frames[0]?.note,
		'label differs: golden "a", rendered "renamed"',
	);
});

test("samples are capped per kind, counts are not", () => {
	const golden = [frame("a", ["aaaa", "bbbb", "cccc", "dddd", "eeee"])];
	const actual = [
		frame("a", ["xxxx", "xxxx", "xxxx", "xxxx", "xxxx"], "#111111/null/3"),
	];
	const diff = diffFrames(golden, actual);
	assert.equal(diff.charRows, 5);
	assert.equal(diff.styleCells, 20);
	assert.equal(diff.samples.filter((s) => s.kind === "chars").length, 3);
	assert.equal(diff.samples.filter((s) => s.kind === "style").length, 3);
	assert.equal(diffFrames(golden, actual, { samples: 1 }).samples.length, 2);
	assert.equal(diffFrames(golden, actual, { samples: 0 }).samples.length, 0);
});

test("the report has a line per frame, the totals and readable samples", () => {
	const golden = [frame("initial", ["│ on │"]), frame("down", ["│ on │"])];
	const actual = [frame("initial", ["│ on │"]), frame("down", ["│ off│"])];
	paint(actual[1], 0, 2, "#9ece6a/#000000/1");
	assert.equal(
		formatDiff(diffFrames(golden, actual)),
		[
			"frame  0 initial  char rows differing: 0  style cells differing: 0",
			"frame  1 down     char rows differing: 1  style cells differing: 1",
			"TOTAL 2 golden / 2 rendered frames  char rows differing: 1  style cells differing: 1",
			"first differences (rows and columns count from 0):",
			"  frame 1 (down) row 0 column 3",
			"    golden   |│ on │|",
			"    rendered |│ off│|",
			`  frame 1 (down) row 0 column 2 style fg/bg/attrs: golden ${STYLE}, rendered #9ece6a/#000000/1`,
		].join("\n"),
	);
});

test("frameFromCells writes the golden's cell format", () => {
	const result = frameFromCells("step", [
		[
			{ ch: "a", fg: "#c0caf5", bg: "#1a1b26", attrs: 1 },
			{ ch: "b", attrs: 0 },
		],
		[
			{ ch: "─", fg: "#7aa2f7", attrs: 2 },
			// Only bold (1) and dim (2) are compared: italic (4) is masked off.
			{ ch: " ", bg: "#0f0f14", attrs: 7 },
		],
	]);
	assert.deepEqual(result, {
		label: "step",
		chars: "ab\n─ ",
		colors: [
			["#c0caf5/#1a1b26/1", "null/null/0"],
			["#7aa2f7/null/2", "null/#0f0f14/3"],
		],
	});
});

test("a wide glyph is one character and two cells", () => {
	// The runtime reports the glyph's cell and then a cell with no character,
	// so the row of characters matches OpenTUI's and the colour grid keeps its
	// width.
	const result = frameFromCells("wide", [
		[
			{ ch: "日", fg: "#ffffff", attrs: 0 },
			{ ch: "", fg: "#ffffff", attrs: 0 },
			{ ch: "x", attrs: 0 },
		],
	]);
	assert.equal(result.chars, "日x");
	assert.deepEqual(result.colors, [
		["#ffffff/null/0", "#ffffff/null/0", "null/null/0"],
	]);
});

test("frames round-trip through the one-frame-per-line file form", (t) => {
	const frames = [frame("a", ["ab"]), frame("b", ["cd"])];
	const text = serializeFrames(frames);
	assert.equal(text.split("\n").length, 5, "[, two frames, ], and the end");
	assert.ok(text.startsWith("[\n{") && text.endsWith("}\n]\n"));
	const path = join(tempDir(t, "frames"), "frames.json");
	writeFileSync(path, text);
	assert.deepEqual(loadFrames(path), frames);
});

test("the committed golden is in the documented format", () => {
	const golden = loadFrames(join(FIXTURE, "parity", "golden", "counter.json"));
	assert.equal(golden.length, 7);
	for (const entry of golden) {
		assert.equal(entry.colors.length, 10);
		assert.ok(entry.colors.every((row) => row.length === 40));
		assert.ok(
			entry.colors
				.flat()
				.every((cell) =>
					/^(?:#[0-9a-f]{6}|null)\/(?:#[0-9a-f]{6}|null)\/[0-3]$/.test(cell),
				),
		);
	}
});

test("a malformed frame file is refused with its frame index", () => {
	assert.throws(
		() => parseFrames({}, "x.json"),
		/x\.json: expected a JSON array/,
	);
	assert.throws(
		() =>
			parseFrames([frame("a", ["x"]), { label: "b", chars: "x" }], "x.json"),
		/x\.json: frame 1 must be \{ label, chars, colors \}/,
	);
	assert.throws(
		() => loadFrames("/nonexistent/x.json"),
		/cannot read the frame file/,
	);
});

test("the fixture case parses, named after its file", () => {
	const parsed = loadCase(join(FIXTURE, "parity", "cases", "counter.json"));
	assert.equal(parsed.name, "counter");
	assert.equal(parsed.module, "counter");
	assert.equal(parsed.export, "Counter");
	assert.deepEqual([parsed.width, parsed.height], [40, 10]);
	assert.deepEqual(parsed.props, {
		title: { value: "Counter" },
		start: { value: 3 },
	});
	assert.deepEqual(parsed.steps[2], [
		"down and plus in one write",
		"\u001b[B+",
	]);
	assert.deepEqual(parsed.steps[4], ["t (a 40 ms timer adds ten)", "t", 150]);
});

test("the contract's example case parses", () => {
	const parsed = parseCase(
		{
			module: "topping/settings-dialog",
			export: "ToppingSettings",
			width: 104,
			height: 31,
			props: {
				initial: { import: ["topping/data", "DEFAULT_VALUES"] },
				notice: { value: true },
			},
			steps: [
				["initial", ""],
				["down", "\u001b[B"],
				["jobs finished", "", 3000],
			],
		},
		"topping-settings",
	);
	assert.deepEqual(parsed.props, {
		initial: { import: ["topping/data", "DEFAULT_VALUES"] },
		notice: { value: true },
	});
	assert.equal(parsed.steps.length, 3);
});

test("a case reports every problem at once", () => {
	assert.throws(
		() =>
			parseCase(
				{
					module: "../escape",
					export: "",
					width: 0,
					height: 31.5,
					props: {
						a: { import: ["m"] },
						b: {},
						c: { value: 1, import: ["m", "n"] },
					},
					steps: [["only a label"], ["l", "d", -1], ["l", 3], ["ok", ""]],
					stepsFile: "steps.json",
				},
				"bad",
			),
		(error: unknown) => {
			assert.ok(error instanceof Error);
			assert.deepEqual(error.message.split("\n"), [
				"bad.json:",
				'  unknown key "stepsFile"',
				'  "module" must be a path under the generated directory without an extension, such as "topping/settings-dialog"',
				'  "export" must be the component\'s export name',
				'  "width" and "height" must be whole numbers above zero',
				'  "props": "a" must be { "import": [module, export] } or { "value": … }',
				'  "props": "b" must be { "import": [module, export] } or { "value": … }',
				'  "props": "c" must be { "import": [module, export] } or { "value": … }',
				'  "steps": step 0 must be [label, data] or [label, data, waitMs]',
				'  "steps": step 1 must be [label, data] or [label, data, waitMs]',
				'  "steps": step 2 must be [label, data] or [label, data, waitMs]',
			]);
			return true;
		},
	);
	assert.throws(
		() =>
			parseCase(
				{ module: "m", export: "E", width: 1, height: 1, steps: [] },
				"c",
			),
		/"steps" must be a non-empty array/,
	);
	assert.throws(
		() => loadCase("/nonexistent/c.json"),
		/cannot read the case file/,
	);
});

test("installDeterminism pins the clock, the zone and a restartable sequence", () => {
	const realNow = Date.now;
	const realRandom = Math.random;
	const zone = process.env.TZ;
	const restore = installDeterminism();
	try {
		assert.equal(Date.now(), FIXED_TIME);
		assert.equal(
			new Date(Date.now()).toISOString(),
			"2026-11-12T17:28:40.000Z",
		);
		assert.equal(process.env.TZ, "UTC");
		assert.equal(new Date(Date.now()).getHours(), 17, "local time is UTC");
		const first = [Math.random(), Math.random(), Math.random()];
		// The shared contract's generator, from its seed: the golden side draws
		// these same numbers.
		assert.deepEqual(
			first,
			[0.3588899802416563, 0.10590326134115458, 0.675290479324758],
		);
		installDeterminism();
		assert.deepEqual([Math.random(), Math.random(), Math.random()], first);
	} finally {
		restore();
	}
	assert.equal(Date.now, realNow);
	assert.equal(Math.random, realRandom);
	assert.equal(process.env.TZ, zone);
});

test("a case's process inherits loader options and nothing else", () => {
	assert.deepEqual(
		defaultNodeArguments([
			"--test-concurrency=0",
			"--import=../../tools/ts-resolve.ts",
			"--stack-trace-limit=10",
			"--import",
			"../../tools/ts-resolve.ts",
			"-C",
			"compiled",
			"--conditions=other",
			"--require",
			"./hook.cjs",
			"--max-old-space-size",
			"4096",
		]),
		[
			"--import=../../tools/ts-resolve.ts",
			"--conditions=compiled",
			"--conditions=other",
			"--require=./hook.cjs",
			"--disable-warning=ExperimentalWarning",
		],
	);
	assert.deepEqual(defaultNodeArguments([]), [
		"--disable-warning=ExperimentalWarning",
	]);
});
