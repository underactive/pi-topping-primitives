// Theme resolution against pi's real `Theme` class, not a double. What a token paints as is
// read from the escape sequences pi itself opens it with, and those are pi's to format, so
// this file is where a pi release that changes them shows up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Theme, type ThemeToken } from "@earendil-works/pi-coding-agent";
import {
	colorToHex,
	type TerminalColorMode,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { createElement as h } from "react";
import { THEME_MAP } from "../src/theme/map.js";
import {
	MOCKUP_PALETTE,
	PALETTE_KEYS,
	theme as palette,
} from "../src/theme/palette.js";
import {
	resolveTheme,
	TERMINAL_DEFAULT,
	TERMINAL_INVERSE,
} from "../src/theme/resolve.js";
import { mount } from "./host-harness.js";

/** pi's built-in dark theme, as shipped: the full token list and concrete colours. */
const dark = JSON.parse(
	readFileSync(
		new URL(
			"./modes/interactive/theme/dark.json",
			import.meta.resolve("@earendil-works/pi-coding-agent"),
		),
		"utf8",
	),
) as { vars: Record<string, string>; colors: Record<string, string> };

/** A real pi theme: the dark theme with some tokens replaced. `""` is the terminal default. */
function piTheme(
	overrides: Partial<Record<ThemeToken, string | number>> = {},
	mode: TerminalColorMode = "truecolor",
	dim: readonly ThemeToken[] = [],
): Theme {
	const fg: Record<string, string | number> = {};
	const bg: Record<string, string | number> = {};
	for (const [token, value] of Object.entries(dark.colors)) {
		(token.endsWith("Bg") ? bg : fg)[token] = dark.vars[value] ?? value;
	}
	for (const [token, value] of Object.entries(overrides)) {
		(token.endsWith("Bg") ? bg : fg)[token] = value;
	}
	return new Theme(fg as never, bg as never, mode, {
		appearance: "dark",
		dim: dim as never,
	});
}

/** How many keys the mockup has of its own; the rest are named after pi's tokens. */
const MOCKUP_KEY_COUNT = 18;

test("every pi theme token is a palette key, the ones the mockup lacks in pi's order", async () => {
	// pi's token table, read by file URL: the package does not export it by name.
	const { THEME_TOKENS } = (await import(
		new URL(
			"./modes/interactive/theme/theme-tokens.js",
			import.meta.resolve("@earendil-works/pi-coding-agent"),
		).href
	)) as { THEME_TOKENS: Record<string, unknown> };
	const tokens = Object.keys(THEME_TOKENS);
	assert.deepEqual([...tokens].sort(), Object.keys(dark.colors).sort());
	const mockupKeys: readonly string[] = PALETTE_KEYS.slice(0, MOCKUP_KEY_COUNT);
	for (const token of tokens) {
		assert.ok((PALETTE_KEYS as readonly string[]).includes(token), token);
	}
	assert.deepEqual(
		PALETTE_KEYS.slice(MOCKUP_KEY_COUNT),
		tokens.filter((token) => !mockupKeys.includes(token)),
	);
	// The four names both have: they keep the mockup's meaning.
	assert.deepEqual(
		tokens.filter((token) => mockupKeys.includes(token)),
		["accent", "border", "muted", "text"],
	);
});

test("MOCKUP_PALETTE holds pi's dark theme for every pi-named key", () => {
	const source = piTheme();
	for (const key of PALETTE_KEYS.slice(MOCKUP_KEY_COUNT)) {
		assert.equal(
			MOCKUP_PALETTE[key],
			colorToHex(source.colors[key as ThemeToken]),
			key,
		);
	}
	// The mockup reads these three from pi too (src/piTheme.ts), so they agree as well.
	assert.equal(MOCKUP_PALETTE.border, MOCKUP_PALETTE.borderMuted);
	assert.equal(MOCKUP_PALETTE.borderFocus, MOCKUP_PALETTE.mdHeading);
	// The mockup darkens toolPendingBg (#34383a) by half; pi darkens it by 20%.
	assert.equal(colorToHex(source.colors.toolPendingBg), "#34383a");
	assert.equal(resolveTheme(source).panel, "#2a2d2e");
});

test("pi's Theme is accepted as it is and every key resolves", () => {
	const resolved = resolveTheme(piTheme());
	assert.equal(resolved.colorMode, "truecolor");
	assert.equal(resolved.defaultForeground, TERMINAL_DEFAULT);
	for (const key of PALETTE_KEYS) assert.equal(typeof resolved[key], "string");
});

test("a theme of concrete colours resolves to the hex pi computes for each token", () => {
	const source = piTheme();
	const resolved = resolveTheme(source);
	for (const key of PALETTE_KEYS) {
		const rule = THEME_MAP[key];
		if (rule.kind !== "token") continue;
		assert.equal(
			resolved[key],
			colorToHex(source.colors[rule.token]),
			`${key} -> ${rule.token}`,
		);
	}
	assert.equal(resolved.panel, "#2a2d2e");
	assert.equal(resolved.backdrop, TERMINAL_DEFAULT);
	assert.equal(resolved.ink, TERMINAL_INVERSE);
});

test("what pi leaves to the terminal is left to the terminal", () => {
	// The shape of pi's default theme on a terminal that reports no colours: neutral text in
	// the terminal's own foreground, quieter tones faint and palette indexes for hues. The
	// panel uses its explicit fallback because toolPendingBg is the terminal default here.
	const source = piTheme(
		{
			text: "",
			muted: "",
			dim: "",
			border: "",
			borderMuted: "",
			accent: 5,
			borderAccent: 5,
			mdHeading: 5,
			success: 2,
			warning: 3,
			error: 1,
			mdLink: 4,
			mdCode: 5,
			selectedBg: "",
			toolPendingBg: "",
		},
		"truecolor",
		["muted", "dim", "border", "borderMuted"],
	);
	const resolved = resolveTheme(source);
	const mockupOwn = Object.fromEntries(
		PALETTE_KEYS.slice(0, MOCKUP_KEY_COUNT).map((key) => [key, resolved[key]]),
	);

	assert.deepEqual(
		{
			...mockupOwn,
			colorMode: resolved.colorMode,
			defaultForeground: resolved.defaultForeground,
		},
		{
			backdrop: TERMINAL_DEFAULT,
			panel: "#2b2d30",
			button: TERMINAL_DEFAULT,
			selection: TERMINAL_DEFAULT,
			selectionDim: TERMINAL_DEFAULT,
			border: `${TERMINAL_DEFAULT}+faint`,
			borderFocus: "ansi:5",
			text: TERMINAL_DEFAULT,
			textDim: `${TERMINAL_DEFAULT}+faint`,
			muted: `${TERMINAL_DEFAULT}+faint`,
			offChip: `${TERMINAL_DEFAULT}+faint`,
			accent: "ansi:5",
			cyan: "ansi:4",
			green: "ansi:2",
			yellow: "ansi:3",
			red: "ansi:1",
			magenta: "ansi:5",
			ink: TERMINAL_INVERSE,
			colorMode: "truecolor",
			defaultForeground: TERMINAL_DEFAULT,
		},
	);
	// The pi-named keys follow the same tokens.
	assert.equal(resolved.borderMuted, `${TERMINAL_DEFAULT}+faint`);
	assert.equal(resolved.dim, `${TERMINAL_DEFAULT}+faint`);
	assert.equal(resolved.mdHeading, "ansi:5");
	assert.equal(resolved.borderAccent, "ansi:5");
	assert.equal(resolved.selectedBg, TERMINAL_DEFAULT);
	assert.equal(resolved.toolPendingBg, TERMINAL_DEFAULT);
	// `theme.colors` has a guess where the terminal decides. Painting it would be wrong
	// wherever the guess is: this is the black bar the resolver must not produce.
	assert.equal(colorToHex(source.colors.selectedBg), "#000000");
	assert.equal(
		resolved.panel,
		"#2b2d30",
		"an uncolourable panel token uses its fallback",
	);
});

test("a faint coloured token keeps its colour and is faint", () => {
	const resolved = resolveTheme(
		piTheme({ muted: "#102030", dim: 8 }, "truecolor", ["muted", "dim"]),
	);
	assert.equal(resolved.textDim, "#102030+faint");
	assert.equal(resolved.muted, "ansi:8+faint");
});

test("on a 256-colour terminal a token resolves to the index pi itself would write", () => {
	const source = piTheme({ success: 2 }, "256color");
	const resolved = resolveTheme(source);
	assert.equal(resolved.colorMode, "256color");
	for (const key of PALETTE_KEYS) {
		const rule = THEME_MAP[key];
		if (rule.kind !== "token") continue;
		const sequence = rule.token.endsWith("Bg")
			? source.getBgAnsi(rule.token as never)
			: source.getFgAnsi(rule.token as never);
		const index = /;5;(\d+)m/.exec(sequence)?.[1];
		assert.equal(resolved[key], `ansi:${index}`, `${key} -> ${rule.token}`);
	}
});

test("a dialog under a pi theme writes the sequences pi writes for the same tokens", () => {
	for (const mode of ["truecolor", "256color"] as const) {
		const source = piTheme(
			{ text: "", muted: "", success: 2, selectedBg: "" },
			mode,
			["muted"],
		);
		const node = h(
			"box",
			{ flexDirection: "row", height: 1, backgroundColor: palette.selection },
			h("text", { fg: palette.accent }, "a"),
			h("text", { fg: palette.text }, "t"),
			h("text", { fg: palette.textDim }, "m"),
			h("text", { fg: palette.ink, bg: palette.green }, "k"),
			h("text", { fg: palette.red }, "e"),
		);
		const { mounted } = mount(node, {
			width: 5,
			height: 1,
			theme: resolveTheme(source),
		});
		const reset = "\x1b[0m";
		assert.equal(
			mounted.lines()[0],
			[
				// accent: pi's own sequence for the token, in this colour mode.
				`${reset}${source.getFgAnsi("accent")}a`,
				// text is the terminal's foreground: nothing but the reset.
				`${reset}t`,
				// muted is the terminal's foreground, faint.
				"\x1b[0;2mm",
				// ink on a success chip: reverse video with the chip's colour as foreground.
				`\x1b[0;7m${source.getFgAnsi("success")}k`,
				`${reset}${source.getFgAnsi("error")}e`,
				reset,
			].join(""),
			mode,
		);
		// No background anywhere: selectedBg is the terminal's own here.
		assert.equal((mounted.lines()[0] ?? "").includes("[48;"), false);
		assert.equal(visibleWidth(mounted.lines()[0] ?? ""), 5);
		mounted.unmount();
	}
});
