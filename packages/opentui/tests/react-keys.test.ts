// `toKeyEvent` as a table. The expected names, modifiers and sequences in the first table are
// what OpenTUI 0.8.3's own `parseKeypress` returns for the same bytes (checked against it when
// this table was written); the second table lists where this package differs on purpose.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type KeyEvent, toKeyEvent } from "../src/react/keys.js";

type Expected = Partial<
	Pick<KeyEvent, "name" | "ctrl" | "meta" | "shift" | "option" | "sequence">
>;

const PLAIN = { ctrl: false, meta: false, shift: false, option: false };

/** [label, data, expected fields]. Unlisted modifiers must be false. */
const LIKE_OPENTUI: readonly (readonly [string, string, Expected])[] = [
	["letter", "a", { name: "a", sequence: "a" }],
	["uppercase letter", "A", { name: "a", shift: true, sequence: "A" }],
	["digit", "1", { name: "1", sequence: "1" }],
	["space", " ", { name: "space", sequence: " " }],
	["enter", "\r", { name: "return", sequence: "\r" }],
	["tab", "\t", { name: "tab" }],
	["shift+tab", "\x1b[Z", { name: "tab", shift: true }],
	["escape", "\x1b", { name: "escape" }],
	["backspace (DEL)", "\x7f", { name: "backspace" }],
	["backspace (BS)", "\b", { name: "backspace" }],
	["delete", "\x1b[3~", { name: "delete" }],
	["insert", "\x1b[2~", { name: "insert" }],
	["up", "\x1b[A", { name: "up" }],
	["down", "\x1b[B", { name: "down" }],
	["right", "\x1b[C", { name: "right" }],
	["left", "\x1b[D", { name: "left" }],
	["home", "\x1b[H", { name: "home" }],
	["end", "\x1b[F", { name: "end" }],
	["page up", "\x1b[5~", { name: "pageup" }],
	["page down", "\x1b[6~", { name: "pagedown" }],
	["f1", "\x1bOP", { name: "f1" }],
	["f5", "\x1b[15~", { name: "f5" }],
	["ctrl+t", "\x14", { name: "t", ctrl: true }],
	["ctrl+c", "\x03", { name: "c", ctrl: true }],
	["ctrl+space", "\x00", { name: "space", ctrl: true }],
	["shift+up", "\x1b[1;2A", { name: "up", shift: true }],
	["ctrl+right", "\x1b[1;5C", { name: "right", ctrl: true }],
	["alt+left", "\x1b[1;3D", { name: "left", meta: true, option: true }],
	["question mark", "?", { name: "?", sequence: "?" }],
	["slash", "/", { name: "/", sequence: "/" }],
	["plus", "+", { name: "+", sequence: "+" }],
	["minus", "-", { name: "-", sequence: "-" }],
	["non-ASCII letter", "é", { name: "é", sequence: "é" }],
	["wide character", "漢", { name: "漢", sequence: "漢" }],
	["pasted text", "hello", { name: "", sequence: "hello" }],
	["unknown escape", "\x1b[999~", { name: "", sequence: "\x1b[999~" }],
	// Kitty keyboard protocol: the key arrives as an escape, `sequence` is still the text.
	["kitty letter", "\x1b[113u", { name: "q", sequence: "q" }],
	[
		"kitty shift+letter",
		"\x1b[97:65;2u",
		{ name: "a", shift: true, sequence: "A" },
	],
	[
		"kitty uppercase letter",
		"\x1b[65u",
		{ name: "a", shift: true, sequence: "A" },
	],
	["kitty non-ASCII letter", "\x1b[233u", { name: "é", sequence: "é" }],
	["kitty space", "\x1b[32u", { name: "space", sequence: " " }],
	["kitty plus", "\x1b[43u", { name: "+", sequence: "+" }],
	["kitty enter", "\x1b[13u", { name: "return", sequence: "\x1b[13u" }],
	["kitty shift+enter", "\x1b[13;2u", { name: "return", shift: true }],
	["kitty escape", "\x1b[27u", { name: "escape" }],
];

/** Deliberate differences from OpenTUI; each is explained in src/react/keys.ts. */
const BY_DESIGN: readonly (readonly [string, string, Expected])[] = [
	// OpenTUI: linefeed. pi-tui reads a bare line feed as Enter.
	["line feed", "\n", { name: "return" }],
	// OpenTUI: meta only. Here Alt always sets both.
	["alt+letter", "\x1bx", { name: "x", meta: true, option: true }],
	["alt+enter", "\x1b\r", { name: "return", meta: true, option: true }],
	// OpenTUI's Kitty parser: name "=", shift. pi-tui names a shifted symbol after the symbol
	// it produced, which is also what OpenTUI's legacy parser says for a typed "+".
	["kitty shifted symbol", "\x1b[61:43;2u", { name: "+", sequence: "+" }],
	// OpenTUI's Kitty parser: sequence "A". Without a reported shifted key pi-tui decodes
	// the base key; terminals report the shifted key under the flags pi requests.
	[
		"kitty shift without a shifted key",
		"\x1b[97;2u",
		{ name: "a", shift: true, sequence: "a" },
	],
	// OpenTUI's Kitty parser: sequence "a". pi-tui decodes text only for plain and shifted
	// keys, so a ctrl key keeps its escape as the sequence. Handlers match these by name.
	[
		"kitty ctrl+letter",
		"\x1b[97;5u",
		{ name: "a", ctrl: true, sequence: "\x1b[97;5u" },
	],
];

for (const [label, data, expected] of [...LIKE_OPENTUI, ...BY_DESIGN]) {
	test(`toKeyEvent: ${label}`, () => {
		const event = toKeyEvent(data);
		const { sequence, ...rest } = expected;
		assert.deepEqual(
			{
				name: event.name,
				ctrl: event.ctrl,
				meta: event.meta,
				shift: event.shift,
				option: event.option,
			},
			{ name: "", ...PLAIN, ...rest },
		);
		if (sequence !== undefined) assert.equal(event.sequence, sequence);
		assert.equal(event.raw, data, "raw is always the data as it arrived");
		assert.equal(event.eventType, "press");
	});
}

/**
 * What real OpenTUI 0.8.3 handed `useKeyboard` for every byte sequence the parity cases
 * send, as the golden generator recorded it (the plan's shared contract lists them). Every
 * one of those events had `eventType: "press"`, `meta: false` and the bytes themselves as
 * its `sequence`. [bytes, name, modifiers that were set]
 */
const PARITY_CASE_KEYS: readonly (readonly [
	string,
	string,
	Partial<Pick<KeyEvent, "ctrl" | "shift">>,
])[] = [
	["\x1b[A", "up", {}],
	["\x1b[B", "down", {}],
	["\x1b[C", "right", {}],
	["\x1b[D", "left", {}],
	[" ", "space", {}],
	["\t", "tab", {}],
	["\x1b[Z", "tab", { shift: true }],
	["\r", "return", {}],
	["\x1b", "escape", {}],
	["\x1b[6~", "pagedown", {}],
	["\x1b[F", "end", {}],
	["\x14", "t", { ctrl: true }],
	["\x12", "r", { ctrl: true }],
	["5", "5", {}],
	["0", "0", {}],
	["f", "f", {}],
];

for (const [data, name, modifiers] of PARITY_CASE_KEYS) {
	test(`toKeyEvent gives what OpenTUI gives for ${JSON.stringify(data)}`, () => {
		assert.deepEqual(toKeyEvent(data), {
			name,
			...PLAIN,
			...modifiers,
			sequence: data,
			raw: data,
			eventType: "press",
		});
	});
}

test("toKeyEvent keeps a modifier chain apart from a key that is itself a plus", () => {
	// pi-tui joins modifiers and key with "+", so the plus key yields an id that cannot be
	// split naively. A Kitty ctrl+plus is the case where both meanings meet in one id.
	const event = toKeyEvent("\x1b[43;5u");
	assert.equal(event.name, "+");
	assert.equal(event.ctrl, true);
	assert.equal(event.shift, false);
});

test("toKeyEvent never names a control character after itself", () => {
	for (const data of ["\x1b[200~", "\x1bX", "\x1b[1~", "\x9b"]) {
		const event = toKeyEvent(data);
		assert.equal(event.name, "", JSON.stringify(data));
		assert.equal(event.sequence, data);
	}
});
