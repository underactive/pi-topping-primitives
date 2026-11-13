// Word wrap against real OpenTUI. `fixtures/opentui-wrap.json` holds texts, a column width
// and the rows OpenTUI 0.8.3 made of each; `fixtures/capture-opentui-wrap.mjs` regenerates
// it (bun, with the mockup repo's node_modules). The rule itself is stated on `wrapWords`.
//
// The table in this file is the short reading list. Every row of it must also be in the
// fixture with the same rows, so its expected values are OpenTUI's and not this package's
// opinion of them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { glyphsOf, textOf, wrapWords } from "../src/host/text.js";
import { createElementNode, createTextNode } from "../src/host/tree.js";
import { mount, type TreeSpec, tree } from "./host-harness.js";

interface WrapCase {
	/** One string, or the string children of one `<text>`. */
	readonly text: string | readonly string[];
	readonly width: number;
	readonly lines: readonly string[];
}

const fixture = JSON.parse(
	readFileSync(
		new URL("./fixtures/opentui-wrap.json", import.meta.url),
		"utf8",
	),
) as { opentui: string; cases: readonly WrapCase[] };

/** What the painter is handed for a `<text>` with these string children. */
function shown(text: string | readonly string[]): string {
	const element = createElementNode("text", {});
	for (const part of typeof text === "string" ? [text] : text) {
		element.children.push(createTextNode(part));
	}
	return textOf(element);
}

/**
 * The cells a line paints. Graphemes without a column are left out on both sides: OpenTUI
 * reports no zero-width space in a row, and pi-tui gives the soft hyphen no column.
 */
function visible(line: string): string {
	return glyphsOf(line)
		.map((glyph) => glyph.text)
		.join("");
}

function wrapped(text: string | readonly string[], width: number): string[] {
	return wrapWords(shown(text), width).map(visible);
}

const key = (text: string | readonly string[], width: number): string =>
	JSON.stringify([text, width]);

const captured = new Map(
	fixture.cases.map((entry) => [key(entry.text, entry.width), entry.lines]),
);

test("the wrap fixture was captured from the OpenTUI version the mockups pin", () => {
	assert.equal(fixture.opentui, "0.8.3");
	assert.ok(fixture.cases.length >= 600);
	// Most of it has to wrap, or the comparison below would prove little.
	const wrapping = fixture.cases.filter(
		(entry) => entry.lines.length > shown(entry.text).split("\n").length,
	);
	assert.ok(wrapping.length >= 400);
});

test("wrapWords makes the rows OpenTUI makes, for every captured text", () => {
	const differing: string[] = [];
	for (const entry of fixture.cases) {
		const actual = wrapped(entry.text, entry.width);
		const expected = entry.lines.map(visible);
		if (JSON.stringify(actual) !== JSON.stringify(expected)) {
			differing.push(
				`${key(entry.text, entry.width)}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`,
			);
		}
	}
	assert.deepEqual(differing, []);
});

// [text, width, the rows OpenTUI 0.8.3 makes]
const HEADLINES: readonly (readonly [string, number, readonly string[]])[] = [
	// Whitespace that would pass the edge ends the line and is left out. It never wraps
	// and never adds a row, so a trailing space costs nothing.
	["not active ", 10, ["not active"]],
	["not active  ", 10, ["not active"]],
	["not active", 10, ["not active"]],
	["missing    ", 10, ["missing   "]],
	["aa bb   ", 5, ["aa bb"]],
	// A word fits when the word itself fits; the space after it may or may not.
	["not active ", 9, ["not ", "active "]],
	["aa bb cc ", 5, ["aa bb", "cc "]],
	["aa bb cc ", 6, ["aa bb ", "cc "]],
	["aa bb ", 2, ["aa", "bb"]],
	["a b c d e f ", 3, ["a b", "c d", "e f"]],
	["alpha beta gamma", 9, ["alpha ", "beta ", "gamma"]],
	["alpha beta gamma", 10, ["alpha beta", "gamma"]],
	["alpha beta gamma", 11, ["alpha beta ", "gamma"]],
	// Several spaces at a break: what fits stays, the rest of the run goes.
	["aa  bb", 3, ["aa ", "bb"]],
	["aa    bb", 3, ["aa ", "bb"]],
	["aa    bb", 4, ["aa  ", "bb"]],
	["aa     bb cc", 4, ["aa  ", "bb ", "cc"]],
	["one two  three   four", 7, ["one two", "three  ", "four"]],
	// Whitespace before the first word is indentation: it is content, and it wraps.
	["  aa bb", 4, ["  aa", "bb"]],
	["   aa bb", 2, ["  ", " ", "aa", "bb"]],
	["      ", 3, ["   ", "   "]],
	["  abcdefgh", 4, ["  ", "abcd", "efgh"]],
	// A word wider than the line starts a new line and is cut at the column limit.
	["abcdefghij", 4, ["abcd", "efgh", "ij"]],
	["ab abcdefghij", 4, ["ab ", "abcd", "efgh", "ij"]],
	["ab abcdefghij cd", 4, ["ab ", "abcd", "efgh", "ij ", "cd"]],
	["abc abcdefghij", 6, ["abc ", "abcdef", "ghij"]],
	["aaaaa bb", 4, ["aaaa", "a bb"]],
	["ab", 1, ["a", "b"]],
	["a b", 1, ["a", "b"]],
	// Explicit line breaks are kept, and each line has its own indentation.
	["one\ntwo three four", 9, ["one", "two three", "four"]],
	["aa bb\n\ncc dd ee", 5, ["aa bb", "", "cc dd", "ee"]],
	["aa bb \ncc", 5, ["aa bb", "cc"]],
	["aa bb\n", 3, ["aa ", "bb", ""]],
	["aa\n     bb", 3, ["aa", "   ", "  ", "bb"]],
	["ab \n cd", 2, ["ab", " ", "cd"]],
	// Nothing to wrap.
	["", 5, [""]],
	[" ", 5, [" "]],
	["\n", 3, ["", ""]],
	// A line may also end after punctuation, which stays on it.
	["foo/bar/baz", 5, ["foo/", "bar/", "baz"]],
	["a-b-c-d-e-f", 4, ["a-b-", "c-d-", "e-f"]],
	["hello, world", 6, ["hello,", "world"]],
	["ab -cd", 3, ["ab ", "-cd"]],
	["a--b", 2, ["a-", "-b"]],
	["~/.pi/agent/settings.json", 10, ["~/.pi/", "agent/", "settings.", "json"]],
	["http://a.b/c?d=e", 6, ["http:/", "/a.b/", "c?d=e"]],
	// An underscore, an equals sign and a symbol are not places to break.
	["foo_bar_baz", 5, ["foo_b", "ar_ba", "z"]],
	["aaa→bbb", 5, ["aaa→b", "bb"]],
	// Columns, not characters: these glyphs are two wide. A line may break between two
	// CJK characters and where one meets an ASCII word character; an emoji is a word.
	["日本語 テキスト", 6, ["日本語", "テキス", "ト"]],
	["ab 日本語", 5, ["ab 日", "本語"]],
	["aa bc日本", 6, ["aa bc", "日本"]],
	["日本語abc", 4, ["日本", "語", "abc"]],
	["日本、語", 4, ["日", "本、", "語"]],
	["ab （日）", 5, ["ab ", "（日", "）"]],
	["aa 😀😀😀", 5, ["aa ", "😀😀", "😀"]],
	["ab😀cd", 3, ["ab", "😀c", "d"]],
];

for (const [text, width, lines] of HEADLINES) {
	test(`wraps like OpenTUI: ${JSON.stringify(text)} in ${width} columns`, () => {
		assert.deepEqual(captured.get(key(text, width)), lines);
		assert.deepEqual(wrapped(text, width), lines);
	});
}

test("the string children of one text wrap as one string", () => {
	const parts = ["aa b", "b cc"];
	assert.deepEqual(captured.get(key(parts, 5)), ["aa bb", "cc"]);
	assert.deepEqual(wrapped(parts, 5), ["aa bb", "cc"]);
});

test("a tab is two columns of whitespace", () => {
	assert.equal(shown("a\tb"), "a  b");
	assert.deepEqual(captured.get(key("a\tb", 10)), ["a  b"]);
	assert.deepEqual(captured.get(key("aa\tbb cc", 5)), ["aa  ", "bb cc"]);
	assert.deepEqual(wrapped("aa\tbb cc", 5), ["aa  ", "bb cc"]);
	// Known difference: OpenTUI leaves out a whole tab that does not fit, and here its first
	// column can stay. OpenTUI makes ["aaa", "b"] of this.
	assert.deepEqual(wrapped("aaa\tb", 4), ["aaa ", "b"]);
});

test("a glyph wider than the whole line takes a row and paints as a blank", () => {
	// OpenTUI makes two rows of one blank cell each; the fixture cannot hold that, because
	// its rows are text.
	assert.deepEqual(wrapWords("日本", 1), ["日", "本"]);
	const spec: TreeSpec = [
		"box",
		{ flexDirection: "row", width: 1, height: 1 },
		["text", { bg: "#aa0000" }, "日"],
	];
	const { mounted } = mount(tree(spec), { width: 3, height: 1 });
	try {
		assert.equal(mounted.charFrame(), "   ");
		assert.deepEqual(
			mounted.cells()[0]?.map((cell) => cell.bg),
			["#aa0000", undefined, undefined],
		);
	} finally {
		mounted.unmount();
	}
});

test("wrapWords never loses a character that is not whitespace", () => {
	// The zero-width space is whitespace to the wrapper and not to `\s`.
	const solid = (text: string): string => text.replace(/[\s\u200b]/gu, "");
	for (const entry of fixture.cases) {
		const text = shown(entry.text);
		assert.equal(solid(wrapWords(text, entry.width).join("")), solid(text));
	}
});

test("every wrapped row fits the width, unless one glyph alone is wider", () => {
	for (const entry of fixture.cases) {
		for (const line of wrapWords(shown(entry.text), entry.width)) {
			const glyphs = glyphsOf(line);
			const columns = glyphs.reduce((sum, glyph) => sum + glyph.width, 0);
			assert.ok(
				columns <= entry.width || glyphs.length === 1,
				`${JSON.stringify(line)} in ${entry.width}`,
			);
		}
	}
});
