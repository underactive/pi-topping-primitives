// Renderer semantics that the OpenTUI fixture does not pin by itself: the layout defaults,
// text sizing and wrapping, how palette sentinels resolve under the mockup palette and under
// a pi theme, and the ANSI lines a pi-tui component returns.
import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { TextAttributes } from "../src/core/index.js";
import { glyphsOf, naturalSize } from "../src/host/text.js";
import { MOCKUP_PALETTE, theme } from "../src/theme/palette.js";
import { type ResolvedTheme, resolveTheme } from "../src/theme/resolve.js";
import {
	FAKE_COLORS,
	fakeTheme,
	mount,
	stripStyles,
	styleOf,
	type TreeSpec,
	tree,
} from "./host-harness.js";

const RED = "#aa0000";
const BLUE = "#0000aa";

/** Background of every cell in row 0, one letter per cell: R, B or `.` for none. */
function backgrounds(spec: TreeSpec, width: number, height = 1): string {
	const { mounted } = mount(tree(spec), { width, height });
	const row = mounted.cells()[0] ?? [];
	mounted.unmount();
	return row
		.map((cell) => (cell.bg === RED ? "R" : cell.bg === BLUE ? "B" : "."))
		.join("");
}

function frame(spec: TreeSpec, width: number, height: number): string[] {
	const { mounted } = mount(tree(spec), { width, height });
	const rows = mounted.charFrame().split("\n");
	mounted.unmount();
	return rows;
}

// --- layout defaults ---------------------------------------------------------------------

test("flexGrow defaults to 0: a box only grows when asked to", () => {
	const row = (grow: Record<string, unknown>): TreeSpec => [
		"box",
		{ flexDirection: "row", width: 10, height: 1 },
		["box", { width: 2, backgroundColor: RED }],
		["box", { ...grow, backgroundColor: BLUE }],
	];
	assert.equal(backgrounds(row({}), 10), "RR........");
	assert.equal(backgrounds(row({ flexGrow: 1 }), 10), "RRBBBBBBBB");
});

test("flexShrink defaults to 0 for a numeric size and to 1 otherwise", () => {
	const row = (
		a: Record<string, unknown>,
		b: Record<string, unknown>,
	): TreeSpec => [
		"box",
		{ flexDirection: "row", width: 10, height: 1 },
		["box", { ...a, backgroundColor: RED }],
		["box", { ...b, backgroundColor: BLUE }],
	];
	// Numeric widths do not give way: the second box runs off the edge.
	assert.equal(backgrounds(row({ width: 8 }, { width: 8 }), 10), "RRRRRRRRBB");
	// Percentages do: 16 columns of wishes share 10.
	assert.equal(
		backgrounds(row({ width: "80%" }, { width: "80%" }), 10),
		"RRRRRBBBBB",
	);
	// An explicit flexShrink wins over the default in both directions.
	assert.equal(
		backgrounds(
			row({ width: 8, flexShrink: 1 }, { width: 8, flexShrink: 1 }),
			10,
		),
		"RRRRRBBBBB",
	);
	assert.equal(
		backgrounds(
			row({ width: "80%", flexShrink: 0 }, { width: "80%", flexShrink: 0 }),
			10,
		),
		"RRRRRRRRBB",
	);
});

test("a numeric height also switches shrinking off", () => {
	const column: TreeSpec = [
		"box",
		{ width: 4, height: 3 },
		["box", { height: 2 }, ["text", {}, "one"]],
		["box", { height: 2 }, ["text", {}, "two"]],
	];
	// Neither box shrinks, so the second starts on row 2 and its second row is cut off.
	assert.deepEqual(frame(column, 4, 3), ["one ", "    ", "two "]);
});

// --- text ---------------------------------------------------------------------------------

test("a text is as wide as its content in a column and does not wrap there", () => {
	const column: TreeSpec = [
		"box",
		{ width: 6, height: 2 },
		["text", {}, "0123456789"],
		["text", {}, "next"],
	];
	// Known difference from OpenTUI, which would wrap the first text onto two rows.
	assert.deepEqual(frame(column, 6, 2), ["012345", "next  "]);
});

test("a text is as tall as its own line count", () => {
	const column: TreeSpec = [
		"box",
		{ width: 6, height: 4 },
		["text", {}, "a\nbb\nccc"],
		["text", {}, "next"],
	];
	assert.deepEqual(frame(column, 6, 4), [
		"a     ",
		"bb    ",
		"ccc   ",
		"next  ",
	]);
});

test("a text in a row shrinks from its natural width and shows the first wrapped line", () => {
	const row: TreeSpec = [
		"box",
		{ flexDirection: "row", width: 12, height: 1 },
		["text", {}, "alpha beta gamma"],
		["box", { width: 4, backgroundColor: RED }],
	];
	// 16 columns of text and 4 of box share 12: the box keeps its 4, the text gets 8 and
	// wraps after "alpha ", whose space still fits.
	assert.deepEqual(frame(row, 12, 1), ["alpha       "]);
	assert.equal(backgrounds(row, 12), "........RRRR");
});

// How a text wraps is pinned against OpenTUI in host-wrap.test.ts.

test("glyphs carry their column width and zero-width graphemes are dropped", () => {
	assert.deepEqual(glyphsOf("a漢"), [
		{ text: "a", width: 1 },
		{ text: "漢", width: 2 },
	]);
	// A combining mark stays with its base; a lone zero-width space takes no cell.
	assert.deepEqual(glyphsOf("é​"), [{ text: "é", width: 1 }]);
	assert.deepEqual(naturalSize("ab\n漢字"), { width: 4, height: 2 });
	assert.deepEqual(naturalSize(""), { width: 1, height: 1 });
});

test("control characters in text become spaces instead of reaching the terminal", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 12, height: 2, border: false },
		["text", { fg: "#ffffff" }, "a\x1b[31mb\tc\rd"],
		["box", { width: 12, height: 1, border: false }],
	];
	const { mounted } = mount(tree(spec), { width: 12, height: 2 });
	// The tab is two columns, as in OpenTUI; every other control character is one space.
	assert.equal(mounted.charFrame().split("\n")[0], "a [31mb  c d");
	// The only escapes in the output are the style sequences this package wrote.
	for (const line of mounted.lines()) {
		assert.equal(stripStyles(line).includes("\x1b"), false);
		assert.equal(visibleWidth(line), 12);
	}
	mounted.unmount();

	const titled: TreeSpec = [
		"box",
		{ width: 12, height: 3, border: true, title: "a\nb\x1bc" },
	];
	assert.equal(frame(titled, 12, 3)[0], "┌─a b c────┐");
});

test("a string outside a text is ignored, and so is a box inside a text", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 8, height: 2 },
		"stray",
		["text", {}, "kept", ["box", { width: 3, backgroundColor: RED }]],
	];
	const { mounted } = mount(tree(spec), { width: 8, height: 2 });
	assert.deepEqual(mounted.charFrame().split("\n"), ["kept    ", "        "]);
	assert.ok(
		mounted.cells().every((row) => row.every((cell) => cell.bg === undefined)),
	);
	mounted.unmount();
});

// --- wide glyphs ---------------------------------------------------------------------------

test("a wide glyph takes two cells and every line stays exactly as wide as the frame", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 8, height: 3, backgroundColor: "#101010" },
		["text", { fg: "#aaaaaa" }, "a漢b"],
		// Seven columns of text in a row that leaves it five: the second glyph is cut in half.
		[
			"box",
			{ flexDirection: "row", height: 1 },
			["text", { fg: "#aaaaaa" }, "x漢字漢"],
			["box", { width: 4 }],
		],
		["text", { fg: "#aaaaaa" }, "\u{1f600}!"],
	];
	const { mounted } = mount(tree(spec), { width: 8, height: 3 });
	const cells = mounted.cells();

	assert.deepEqual(
		cells[0]?.slice(0, 5).map((cell) => cell.ch),
		["a", "漢", "", "b", " "],
	);
	assert.equal(
		styleOf(cells[0]?.[2] ?? { ch: "", attrs: 0 }),
		"#aaaaaa/#101010/0",
	);
	// The half glyph became a space in the text's own style.
	assert.deepEqual(
		cells[1]?.map((cell) => cell.ch),
		["x", "漢", "", " ", " ", " ", " ", " "],
	);
	assert.deepEqual(mounted.charFrame().split("\n"), [
		"a漢b    ",
		"x漢     ",
		"\u{1f600}!     ",
	]);
	for (const line of mounted.lines()) assert.equal(visibleWidth(line), 8);
	mounted.unmount();
});

test("covering half of a wide glyph blanks the other half", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 6, height: 1 },
		["text", {}, "漢字漢"],
		// Covers columns 1 and 2: the second half of the first glyph, the first of the second.
		[
			"box",
			{
				position: "absolute",
				left: 1,
				top: 0,
				width: 2,
				height: 1,
				backgroundColor: RED,
			},
		],
	];
	const { mounted } = mount(tree(spec), { width: 6, height: 1 });
	assert.deepEqual(
		mounted.cells()[0]?.map((cell) => cell.ch),
		[" ", " ", " ", " ", "漢", ""],
	);
	assert.equal(visibleWidth(mounted.lines()[0] ?? ""), 6);
	mounted.unmount();
});

test("a wide glyph that the frame edge would cut is not painted", () => {
	const spec: TreeSpec = ["box", { width: 3, height: 1 }, ["text", {}, "ab漢"]];
	const { mounted } = mount(tree(spec), { width: 3, height: 1 });
	assert.deepEqual(mounted.charFrame().split("\n"), ["ab "]);
	assert.equal(visibleWidth(mounted.lines()[0] ?? ""), 3);
	mounted.unmount();
});

// --- palette sentinels ---------------------------------------------------------------------

/** A small dialog that touches every kind of palette use. `p` is the palette to draw with. */
function dialog(p: Readonly<Record<string, string>>): TreeSpec {
	return [
		"box",
		{ width: "100%", height: "100%", backgroundColor: p.backdrop },
		[
			"box",
			{
				width: 20,
				height: 6,
				border: true,
				borderStyle: "rounded",
				borderColor: p.borderFocus,
				backgroundColor: p.panel,
				title: " T ",
			},
			["text", { fg: p.text }, "plain"],
			[
				"box",
				{ flexDirection: "row", height: 1, backgroundColor: p.selection },
				["text", { fg: p.accent }, "selected"],
			],
			[
				"box",
				{ flexDirection: "row", height: 1, backgroundColor: p.selectionDim },
				["text", { fg: p.textDim }, "unfocused"],
			],
			[
				"box",
				{ flexDirection: "row", height: 1 },
				[
					"text",
					{ fg: p.ink, bg: p.green, attributes: TextAttributes.BOLD },
					" On ",
				],
				["text", { fg: p.muted, bg: p.button }, " Off "],
				["text", { fg: p.red }, "r"],
				["text", { fg: p.yellow }, "y"],
				["text", { fg: p.cyan }, "c"],
				["text", { fg: p.magenta }, "m"],
				["text", { fg: p.text, bg: p.offChip }, "o"],
				["text", { fg: p.border }, "b"],
			],
		],
	];
}

test("sentinels with the mockup palette paint the same cells as the mockup's literal hex", () => {
	const withSentinels = mount(tree(dialog(theme)), { width: 22, height: 7 });
	const withHex = mount(tree(dialog(MOCKUP_PALETTE)), { width: 22, height: 7 });
	assert.deepEqual(withSentinels.mounted.cells(), withHex.mounted.cells());
	assert.deepEqual(withSentinels.mounted.lines(), withHex.mounted.lines());
	// And the colours really are the palette's: this is not two blank frames agreeing.
	assert.equal(
		styleOf(withHex.mounted.cells()[0]?.[0] ?? { ch: "", attrs: 0 }),
		"#cd9a22/#1a1c1d/0",
	);
	assert.equal(
		styleOf(withHex.mounted.cells()[6]?.[0] ?? { ch: "", attrs: 0 }),
		"#ffffff/#0f0f14/0",
	);
	withSentinels.mounted.unmount();
	withHex.mounted.unmount();
});

test("a literal hex colour paints as itself under every theme", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 4, height: 1, backgroundColor: "#213B49" },
		["text", { fg: "#A798D7" }, "ab"],
	];
	for (const resolved of [MOCKUP_PALETTE, resolveTheme(fakeTheme())]) {
		const { mounted } = mount(tree(spec), {
			width: 4,
			height: 1,
			theme: resolved,
		});
		assert.equal(
			styleOf(mounted.cells()[0]?.[0] ?? { ch: "", attrs: 0 }),
			"#a798d7/#213b49/0",
		);
		assert.match(mounted.lines()[0] ?? "", /38;2;167;152;215/);
		assert.match(mounted.lines()[0] ?? "", /48;2;33;59;73/);
		mounted.unmount();
	}
});

test("under a pi theme the palette resolves to the theme's tokens", () => {
	const { mounted } = mount(tree(dialog(theme)), {
		width: 22,
		height: 7,
		theme: resolveTheme(fakeTheme()),
	});
	const cells = mounted.cells();
	const at = (x: number, y: number) =>
		styleOf(cells[y]?.[x] ?? { ch: "", attrs: 0 });

	// The panel is toolPendingBg (#303030) darkened by 20%.
	assert.equal(at(0, 0), `${FAKE_COLORS.mdHeading}/#262626/0`);
	// The backdrop remains the terminal default; the panel and its text use the darkened RGB.
	assert.equal(at(21, 6), "-/-/0");
	assert.equal(at(10, 1), `-/#262626/0`);
	assert.equal(at(1, 1), `${FAKE_COLORS.text}/#262626/0`);
	// Selected row: accent on selectedBg. Unfocused row: muted on toolPendingBg.
	assert.equal(at(1, 2), `${FAKE_COLORS.accent}/${FAKE_COLORS.selectedBg}/0`);
	assert.equal(at(1, 3), `${FAKE_COLORS.muted}/${FAKE_COLORS.toolPendingBg}/0`);
	// The rest of the row: " On " is 1..4, " Off " is 5..9, then one letter per colour.
	assert.equal(at(5, 4), `${FAKE_COLORS.dim}/${FAKE_COLORS.selectedBg}/0`);
	assert.equal(at(10, 4), `${FAKE_COLORS.error}/#262626/0`);
	assert.equal(at(11, 4), `${FAKE_COLORS.warning}/#262626/0`);
	assert.equal(at(12, 4), `${FAKE_COLORS.mdLink}/#262626/0`);
	assert.equal(at(13, 4), `${FAKE_COLORS.mdCode}/#262626/0`);
	assert.equal(at(14, 4), `${FAKE_COLORS.text}/${FAKE_COLORS.dim}/0`);
	// The mockup's `border` is pi's `borderMuted`.
	assert.equal(at(15, 4), `${FAKE_COLORS.borderMuted}/#262626/0`);
	mounted.unmount();
});

test("ink on a chip paints reverse video with the chip's colour as foreground", () => {
	const { mounted } = mount(tree(dialog(theme)), {
		width: 22,
		height: 7,
		theme: resolveTheme(fakeTheme()),
	});
	const chip = mounted.cells()[4]?.slice(1, 5) ?? [];
	assert.deepEqual(
		chip.map((cell) => cell.ch),
		[" ", "O", "n", " "],
	);
	for (const cell of chip) {
		assert.equal(cell.fg, FAKE_COLORS.success);
		assert.equal(cell.bg, undefined);
		assert.equal(cell.attrs, TextAttributes.BOLD | TextAttributes.INVERSE);
	}
	// SGR 1 (bold) and 7 (reverse), the success colour as foreground, and no background.
	const line = mounted.lines()[4] ?? "";
	assert.ok(
		line.includes("\x1b[0;1;7m\x1b[38;2;160;0;7m On "),
		JSON.stringify(line),
	);
	mounted.unmount();

	// With the mockup palette ink is an ordinary colour.
	const plain = mount(tree(dialog(theme)), { width: 22, height: 7 });
	assert.equal(
		styleOf(plain.mounted.cells()[4]?.[1] ?? { ch: "", attrs: 0 }),
		"#16161e/#9ece6a/1",
	);
	plain.mounted.unmount();
});

test("ink with nothing behind it is plain reverse video, and as a background it is none", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 4, height: 2 },
		["text", { fg: theme.ink }, "ab"],
		["text", { fg: "#123456", bg: theme.ink }, "cd"],
	];
	const { mounted } = mount(tree(spec), {
		width: 4,
		height: 2,
		theme: resolveTheme(fakeTheme()),
	});
	const cells = mounted.cells();
	assert.deepEqual(cells[0]?.[0], { ch: "a", attrs: TextAttributes.INVERSE });
	assert.deepEqual(cells[1]?.[0], { ch: "c", fg: "#123456", attrs: 0 });
	mounted.unmount();
});

test("a theme panel paints over what is under it", () => {
	const spec = (panel: string | undefined): TreeSpec => [
		"box",
		{ width: 8, height: 2 },
		["text", { fg: "#123456", bg: "#654321" }, "under.."],
		[
			"box",
			{
				position: "absolute",
				left: 2,
				top: 0,
				width: 3,
				height: 1,
				...(panel === undefined ? {} : { backgroundColor: panel }),
			},
		],
	];
	const pi = resolveTheme(fakeTheme());

	const covered = mount(tree(spec(theme.panel)), {
		width: 8,
		height: 2,
		theme: pi,
	});
	assert.deepEqual(covered.mounted.charFrame().split("\n"), [
		"un   .. ",
		"        ",
	]);
	assert.deepEqual(covered.mounted.cells()[0]?.[3], {
		ch: " ",
		bg: "#262626",
		attrs: 0,
	});
	covered.mounted.unmount();

	// No background, or OpenTUI's "transparent", paints nothing and hides nothing.
	for (const seeThrough of [undefined, "transparent"]) {
		const open = mount(tree(spec(seeThrough)), {
			width: 8,
			height: 2,
			theme: pi,
		});
		assert.deepEqual(open.mounted.charFrame().split("\n"), [
			"under.. ",
			"        ",
		]);
		open.mounted.unmount();
	}
});

test("without a colour, text and borders use OpenTUI's white or the pi terminal's default", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 6, height: 3, border: true },
		["text", {}, "ab"],
	];
	const mockup = mount(tree(spec), { width: 6, height: 3 });
	assert.equal(
		styleOf(mockup.mounted.cells()[0]?.[0] ?? { ch: "", attrs: 0 }),
		"#ffffff/-/0",
	);
	assert.equal(
		styleOf(mockup.mounted.cells()[1]?.[1] ?? { ch: "", attrs: 0 }),
		"#ffffff/-/0",
	);
	mockup.mounted.unmount();

	const pi = mount(tree(spec), {
		width: 6,
		height: 3,
		theme: resolveTheme(fakeTheme()),
	});
	assert.deepEqual(pi.mounted.cells()[0]?.[0], { ch: "┌", attrs: 0 });
	assert.deepEqual(pi.mounted.cells()[1]?.[1], { ch: "a", attrs: 0 });
	// Nothing but resets and characters: no colour is forced on a light terminal.
	assert.equal(pi.mounted.lines()[1], "\x1b[0m│ab  │\x1b[0m");
	pi.mounted.unmount();
});

// --- ANSI lines ----------------------------------------------------------------------------

test("lines write truecolor through pi-tui and reset at every style change and line end", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 6, height: 1, backgroundColor: "#102030" },
		[
			"text",
			{ fg: "#a0b0c0", attributes: TextAttributes.BOLD | TextAttributes.DIM },
			"ab",
		],
	];
	const { mounted } = mount(tree(spec), { width: 6, height: 1 });
	assert.deepEqual(mounted.lines(), [
		"\x1b[0;1;2m\x1b[38;2;160;176;192m\x1b[48;2;16;32;48mab" +
			"\x1b[0m\x1b[38;2;255;255;255m\x1b[48;2;16;32;48m    \x1b[0m",
	]);
	mounted.unmount();
});

test("lines use palette indexes on a 256-colour terminal", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 4, height: 1, backgroundColor: theme.selection },
		["text", { fg: theme.accent }, "ab"],
	];
	const { mounted } = mount(tree(spec), {
		width: 4,
		height: 1,
		theme: resolveTheme(fakeTheme(FAKE_COLORS, "256color")),
	});
	const line = mounted.lines()[0] ?? "";
	assert.match(line, /\[38;5;\d+m/);
	assert.match(line, /\[48;5;\d+m/);
	assert.equal(line.includes(";2;"), false, JSON.stringify(line));
	assert.equal(visibleWidth(line), 4);
	mounted.unmount();
});

test("every attribute bit has its SGR code", () => {
	const all =
		TextAttributes.BOLD |
		TextAttributes.DIM |
		TextAttributes.ITALIC |
		TextAttributes.UNDERLINE |
		TextAttributes.BLINK |
		TextAttributes.INVERSE |
		TextAttributes.HIDDEN |
		TextAttributes.STRIKETHROUGH;
	const spec: TreeSpec = [
		"box",
		{ width: 1, height: 1 },
		["text", { fg: "#000000", attributes: all }, "x"],
	];
	const { mounted } = mount(tree(spec), { width: 1, height: 1 });
	assert.equal(
		mounted.lines()[0],
		"\x1b[0;1;2;3;4;5;7;8;9m\x1b[38;2;0;0;0mx\x1b[0m",
	);
	mounted.unmount();
});

test("a colour that is not hex stays in the cell and out of the line", () => {
	const spec: TreeSpec = [
		"box",
		{ width: 2, height: 1 },
		["text", { fg: "Red", bg: "#12345678" }, "x"],
	];
	const { mounted } = mount(tree(spec), { width: 2, height: 1 });
	// Visible to a parity diff, which would show OpenTUI's hex next to it.
	assert.deepEqual(mounted.cells()[0]?.[0], {
		ch: "x",
		fg: "red",
		bg: "#12345678",
		attrs: 0,
	});
	assert.equal(
		mounted.lines()[0],
		"\x1b[0mx\x1b[0m\x1b[38;2;255;255;255m \x1b[0m",
	);
	mounted.unmount();
});

test("every line is exactly the frame's width, at any size", () => {
	for (const [width, height] of [
		[1, 1],
		[7, 3],
		[22, 7],
		[40, 12],
		[0, 2],
		[5, 0],
	] as const) {
		const { mounted } = mount(tree(dialog(theme)), { width, height });
		const lines = mounted.lines();
		assert.equal(lines.length, height);
		for (const line of lines)
			assert.equal(visibleWidth(line), width, `${width}x${height}`);
		assert.equal(mounted.cells().length, height);
		mounted.unmount();
	}
});

test("a faint colour adds the DIM attribute, and a palette index is written as an index", () => {
	const resolved: ResolvedTheme = {
		...MOCKUP_PALETTE,
		text: "terminal:default",
		textDim: "terminal:default+faint",
		border: "#102030+faint",
		accent: "ansi:5",
		green: "ansi:2",
		ink: "terminal:inverse",
		selection: "ansi:236",
	};
	const spec: TreeSpec = [
		"box",
		{ width: 7, height: 3, border: true, borderColor: theme.border },
		[
			"box",
			{ flexDirection: "row", height: 1, backgroundColor: theme.selection },
			["text", { fg: theme.accent }, "a"],
			["text", { fg: theme.text }, "t"],
			["text", { fg: theme.textDim, attributes: TextAttributes.BOLD }, "d"],
			["text", { fg: theme.ink, bg: theme.green }, "k"],
			// A faint colour used as a background is just the colour.
			["text", { fg: theme.text, bg: theme.border }, "b"],
		],
	];
	for (const colorMode of ["truecolor", "256color"] as const) {
		const { mounted } = mount(tree(spec), {
			width: 7,
			height: 3,
			theme: { ...resolved, colorMode },
		});
		const row = mounted.cells()[1] ?? [];
		assert.deepEqual(row.slice(0, 6), [
			{ ch: "│", fg: "#102030", attrs: TextAttributes.DIM },
			{ ch: "a", fg: "ansi:5", bg: "ansi:236", attrs: 0 },
			{ ch: "t", bg: "ansi:236", attrs: 0 },
			{
				ch: "d",
				bg: "ansi:236",
				attrs: TextAttributes.BOLD | TextAttributes.DIM,
			},
			{ ch: "k", fg: "ansi:2", attrs: TextAttributes.INVERSE },
			{ ch: "b", bg: "#102030", attrs: 0 },
		]);
		const line = mounted.lines()[1] ?? "";
		// Indexes are the user's palette colours: the same sequence in either colour mode.
		assert.ok(
			line.includes("\x1b[0m\x1b[38;5;5m\x1b[48;5;236ma"),
			JSON.stringify(line),
		);
		assert.ok(line.includes("\x1b[0m\x1b[48;5;236mt"), JSON.stringify(line));
		assert.ok(
			line.includes("\x1b[0;1;2m\x1b[48;5;236md"),
			JSON.stringify(line),
		);
		assert.ok(line.includes("\x1b[0;7m\x1b[38;5;2mk"), JSON.stringify(line));
		assert.equal(visibleWidth(line), 7);
		mounted.unmount();
	}
});
