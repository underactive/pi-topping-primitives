// The palette, the mapping table and theme resolution against a pretend pi theme.
import assert from "node:assert/strict";
import { test } from "node:test";
import { indexedColor } from "@earendil-works/pi-tui";
import {
	darken,
	mix,
	THEME_MAP,
	type ThemeMap,
	token,
} from "../src/theme/map.js";
import { MOCKUP_PALETTE, PALETTE_KEYS, theme } from "../src/theme/palette.js";
import {
	type ResolvedTheme,
	resolveColor,
	resolveTheme,
	splitFaint,
	TERMINAL_DEFAULT,
	TERMINAL_INVERSE,
	type ThemeSource,
	toTerminalColor,
} from "../src/theme/resolve.js";
import { FAKE_COLORS, fakeTheme } from "./host-harness.js";

/** The mockup's own keys, in its order; every other key is a pi theme token of that name. */
const MOCKUP_KEYS = [
	"backdrop",
	"panel",
	"button",
	"selection",
	"selectionDim",
	"border",
	"borderFocus",
	"text",
	"textDim",
	"muted",
	"offChip",
	"accent",
	"cyan",
	"green",
	"yellow",
	"red",
	"magenta",
	"ink",
] as const;

/** The keys named after a pi token, which `theme-pi.test.ts` holds against pi's own list. */
const PI_TOKEN_KEYS = PALETTE_KEYS.slice(MOCKUP_KEYS.length);

test("the palette has the mockup's eighteen keys, in its order, then pi's tokens", () => {
	assert.deepEqual(PALETTE_KEYS.slice(0, MOCKUP_KEYS.length), [...MOCKUP_KEYS]);
	assert.equal(PALETTE_KEYS.length, 70);
	assert.equal(new Set(PALETTE_KEYS).size, PALETTE_KEYS.length);
	assert.deepEqual(Object.keys(theme), [...PALETTE_KEYS]);
	assert.deepEqual(Object.keys(MOCKUP_PALETTE), [...PALETTE_KEYS]);
	assert.deepEqual(Object.keys(THEME_MAP).sort(), [...PALETTE_KEYS].sort());
});

test("theme holds one distinct sentinel per key and no colours", () => {
	for (const key of PALETTE_KEYS) assert.equal(theme[key], `pi:${key}`);
	assert.equal(new Set(Object.values(theme)).size, PALETTE_KEYS.length);
	assert.ok(Object.isFrozen(theme));
});

test("MOCKUP_PALETTE is the mockup's hex as its goldens are recorded", () => {
	// Copied from the mockup repo's src/theme.ts, evaluated with pi's dark theme selected (its
	// parity/pi-agent fixture). A change there has to be made here too, or parity runs paint
	// the wrong colours. The pi-named keys are held against pi's dark theme in theme-pi.test.ts.
	const mockupOwn = Object.fromEntries(
		MOCKUP_KEYS.map((key) => [key, MOCKUP_PALETTE[key]]),
	);
	assert.deepEqual(mockupOwn, {
		backdrop: "#0f0f14",
		panel: "#1a1c1d",
		button: "#24283b",
		selection: "#2e3c64",
		selectionDim: "#232433",
		border: "#768186",
		borderFocus: "#cd9a22",
		text: "#c0caf5",
		textDim: "#a9b1d6",
		muted: "#565f89",
		offChip: "#414868",
		accent: "#7aa2f7",
		cyan: "#7dcfff",
		green: "#9ece6a",
		yellow: "#e0af68",
		red: "#f7768e",
		magenta: "#bb9af7",
		ink: "#16161e",
	});
	for (const key of PI_TOKEN_KEYS) {
		assert.match(MOCKUP_PALETTE[key], /^#[0-9a-f]{6}$/, key);
	}
	assert.ok(Object.isFrozen(MOCKUP_PALETTE));
	// It is a valid resolved theme as it stands: this line is the type-level half of that.
	const asResolved: ResolvedTheme = MOCKUP_PALETTE;
	assert.equal(asResolved.colorMode, undefined);
});

test("THEME_MAP is the plan's table, and every pi-named key is its own token", () => {
	const mockupOwn = Object.fromEntries(
		MOCKUP_KEYS.map((key) => [key, THEME_MAP[key]]),
	);
	for (const key of PI_TOKEN_KEYS) {
		assert.deepEqual(THEME_MAP[key], { kind: "token", token: key }, key);
	}
	assert.deepEqual(mockupOwn, {
		backdrop: { kind: "default" },
		panel: {
			kind: "darken",
			token: "toolPendingBg",
			amount: 0.2,
			fallback: "#2b2d30",
		},
		button: { kind: "token", token: "selectedBg" },
		selection: { kind: "token", token: "selectedBg" },
		selectionDim: { kind: "token", token: "toolPendingBg" },
		border: { kind: "token", token: "borderMuted" },
		borderFocus: { kind: "token", token: "mdHeading" },
		text: { kind: "token", token: "text" },
		textDim: { kind: "token", token: "muted" },
		muted: { kind: "token", token: "dim" },
		offChip: { kind: "token", token: "dim" },
		accent: { kind: "token", token: "accent" },
		cyan: { kind: "token", token: "mdLink" },
		green: { kind: "token", token: "success" },
		yellow: { kind: "token", token: "warning" },
		red: { kind: "token", token: "error" },
		magenta: { kind: "token", token: "mdCode" },
		ink: { kind: "inverse" },
	});
});

test("resolveTheme reads every key from the pi theme's colors", () => {
	const resolved = resolveTheme(fakeTheme());
	// A pi-named key is its token's colour, or the terminal default where the double has none.
	const fake: Readonly<Record<string, string>> = FAKE_COLORS;
	const piNamed = Object.fromEntries(
		PI_TOKEN_KEYS.map((key) => [key, fake[key] ?? TERMINAL_DEFAULT]),
	);
	assert.equal(resolved.mdHeading, FAKE_COLORS.mdHeading);
	assert.equal(resolved.syntaxKeyword, TERMINAL_DEFAULT);
	assert.deepEqual(
		{ ...resolved },
		{
			...piNamed,
			backdrop: TERMINAL_DEFAULT,
			panel: "#262626",
			button: FAKE_COLORS.selectedBg,
			selection: FAKE_COLORS.selectedBg,
			selectionDim: FAKE_COLORS.toolPendingBg,
			border: FAKE_COLORS.borderMuted,
			borderFocus: FAKE_COLORS.mdHeading,
			text: FAKE_COLORS.text,
			textDim: FAKE_COLORS.muted,
			muted: FAKE_COLORS.dim,
			offChip: FAKE_COLORS.dim,
			accent: FAKE_COLORS.accent,
			cyan: FAKE_COLORS.mdLink,
			green: FAKE_COLORS.success,
			yellow: FAKE_COLORS.warning,
			red: FAKE_COLORS.error,
			magenta: FAKE_COLORS.mdCode,
			ink: TERMINAL_INVERSE,
			colorMode: "truecolor",
			defaultForeground: TERMINAL_DEFAULT,
		},
	);
	assert.ok(Object.isFrozen(resolved));
});

test("resolveTheme carries the theme's colour mode", () => {
	assert.equal(
		resolveTheme(fakeTheme(FAKE_COLORS, "256color")).colorMode,
		"256color",
	);
});

test("resolveTheme turns every pi colour form into lowercase hex", () => {
	const resolved = resolveTheme(
		fakeTheme({
			...FAKE_COLORS,
			accent: "#ABCDEF",
			borderMuted: "okhsl(231 57% 65%)",
		}),
	);
	assert.equal(resolved.accent, "#abcdef");
	assert.match(resolved.border, /^#[0-9a-f]{6}$/);
	assert.equal(resolved.borderMuted, resolved.border);
});

test("a token the pi theme lacks resolves to the terminal default, not a throw", () => {
	const { accent: _accent, ...withoutAccent } = FAKE_COLORS;
	assert.equal(resolveTheme(fakeTheme(withoutAccent)).accent, TERMINAL_DEFAULT);
});

test("a darken rule scales RGB channels and clamps its amount", () => {
	const colors = { ...FAKE_COLORS, toolPendingBg: "#7fa10f" };
	const map: ThemeMap = {
		...THEME_MAP,
		panel: darken("toolPendingBg", 0.5),
		backdrop: darken("toolPendingBg", -1),
		selection: darken("toolPendingBg", 2),
	};
	const resolved = resolveTheme(fakeTheme(colors), map);

	assert.equal(resolved.panel, "#405108");
	assert.equal(
		resolved.backdrop,
		"#7fa10f",
		"a negative amount is clamped to zero",
	);
	assert.equal(resolved.selection, "#000000", "an amount above one is clamped");
});

test("a darken rule uses its fallback when pi has no RGB token value", () => {
	const map: ThemeMap = {
		...THEME_MAP,
		panel: darken("toolPendingBg", 0.5, "#2B2D30"),
	};
	const { toolPendingBg: _toolPendingBg, ...withoutPending } = FAKE_COLORS;
	assert.equal(resolveTheme(fakeTheme(withoutPending), map).panel, "#2b2d30");

	const indexed: ThemeSource = {
		colors: { toolPendingBg: indexedColor(236) },
		getColorMode: () => "256color",
	};
	assert.equal(resolveTheme(indexed, map).panel, "#2b2d30");
});

test("a mix rule blends two tokens through pi-tui", () => {
	const map: ThemeMap = {
		...THEME_MAP,
		selectionDim: mix("selectedBg", "toolPendingBg", 0.5),
		button: mix("selectedBg", "toolPendingBg", 0),
		selection: mix("selectedBg", "toolPendingBg", 1),
		border: mix("selectedBg", "thinkingMax", 0.5),
		accent: mix("thinkingMax", "selectedBg", 0.5),
		cyan: mix("selectedBg", "toolPendingBg", 7),
	};
	const colors = {
		...FAKE_COLORS,
		selectedBg: "#000000",
		toolPendingBg: "#ffffff",
	};
	const resolved = resolveTheme(fakeTheme(colors), map);

	assert.equal(resolved.button, "#000000", "amount 0 is the first colour");
	assert.equal(resolved.selection, "#ffffff", "amount 1 is the second colour");
	assert.equal(resolved.cyan, "#ffffff", "an amount above 1 is clamped");
	assert.match(
		resolved.selectionDim,
		/^#([0-9a-f]{2})\1\1$/,
		"black and white mix to a grey",
	);
	assert.notEqual(resolved.selectionDim, "#000000");
	assert.notEqual(resolved.selectionDim, "#ffffff");
	assert.equal(
		resolved.border,
		"#000000",
		"a missing second token leaves the first",
	);
	assert.equal(
		resolved.accent,
		TERMINAL_DEFAULT,
		"a missing first token has nothing to mix",
	);
});

test("the rule helpers return frozen rules", () => {
	assert.ok(Object.isFrozen(token("accent")));
	assert.ok(Object.isFrozen(darken("toolPendingBg", 0.5)));
	assert.ok(Object.isFrozen(mix("accent", "border", 0.25)));
	assert.ok(Object.isFrozen(THEME_MAP));
	for (const rule of Object.values(THEME_MAP)) assert.ok(Object.isFrozen(rule));
});

test("resolveColor looks sentinels up and passes literals through", () => {
	const pi = resolveTheme(fakeTheme());

	// Sentinels follow the theme they are resolved with.
	assert.equal(resolveColor(theme.accent, MOCKUP_PALETTE), "#7aa2f7");
	assert.equal(resolveColor(theme.accent, pi), FAKE_COLORS.accent);
	assert.equal(resolveColor(theme.ink, MOCKUP_PALETTE), "#16161e");
	assert.equal(resolveColor(theme.ink, pi), TERMINAL_INVERSE);
	assert.equal(resolveColor(theme.panel, MOCKUP_PALETTE), "#1a1c1d");
	assert.equal(resolveColor(theme.mdHeading, MOCKUP_PALETTE), "#cd9a22");
	assert.equal(resolveColor(theme.mdHeading, pi), FAKE_COLORS.mdHeading);
	assert.equal(resolveColor(theme.panel, pi), "#262626");

	// A literal is the same colour under every theme, lowercased, short form expanded.
	for (const resolved of [MOCKUP_PALETTE, pi]) {
		assert.equal(resolveColor("#A798D7", resolved), "#a798d7");
		assert.equal(resolveColor("#Fa0", resolved), "#ffaa00");
	}

	// Not a colour at all.
	for (const unset of [undefined, null, 7, "", "transparent", "pi:nope"]) {
		assert.equal(resolveColor(unset, pi), undefined, String(unset));
	}

	// A resolved theme may spell hex in upper case, or make a key see-through.
	const custom: ResolvedTheme = {
		...MOCKUP_PALETTE,
		accent: "#ABCDEF",
		panel: "transparent",
	};
	assert.equal(resolveColor(theme.accent, custom), "#abcdef");
	assert.equal(resolveColor(theme.panel, custom), undefined);
});

test("a theme without sequence getters, or with failing ones, resolves from colors", () => {
	const plain = fakeTheme({ ...FAKE_COLORS, accent: "#112233" });
	assert.equal(resolveTheme(plain).accent, "#112233");

	// An older or foreign theme object may throw for a token it does not know.
	const throwing: ThemeSource = {
		...plain,
		getFgAnsi: () => {
			throw new Error("Unknown theme color");
		},
		getBgAnsi: () => "not a colour sequence",
	};
	assert.equal(resolveTheme(throwing).accent, "#112233");
	assert.equal(resolveTheme(throwing).selection, FAKE_COLORS.selectedBg);
});

test("a palette index in colors stays an index", () => {
	const indexed: ThemeSource = {
		colors: { accent: indexedColor(5), selectedBg: indexedColor(236) },
		getColorMode: () => "256color",
	};
	const resolved = resolveTheme(indexed);
	assert.equal(resolved.accent, "ansi:5");
	assert.equal(resolved.selection, "ansi:236");
});

test("sequence getters win over colors, slot by slot", () => {
	const asked: string[] = [];
	const source: ThemeSource = {
		...fakeTheme(),
		getFgAnsi(token) {
			asked.push(`fg:${token}`);
			return token === "accent" ? "\x1b[38;5;13m" : "\x1b[39m\x1b[2m";
		},
		getBgAnsi(token) {
			asked.push(`bg:${token}`);
			return token === "selectedBg" ? "\x1b[48;2;1;2;3m" : "\x1b[49m";
		},
	};
	const resolved = resolveTheme(source);
	assert.equal(resolved.accent, "ansi:13");
	assert.equal(resolved.text, `${TERMINAL_DEFAULT}+faint`);
	assert.equal(resolved.selection, "#010203");
	assert.equal(resolved.selectionDim, TERMINAL_DEFAULT);
	// Background tokens are asked for as backgrounds, everything else as foregrounds.
	assert.ok(
		asked.includes("bg:selectedBg") && asked.includes("bg:toolPendingBg"),
	);
	assert.ok(
		asked.every((entry) => entry.startsWith("bg:") === entry.endsWith("Bg")),
	);
});

test("a mix does not blend with a colour pi leaves to the terminal", () => {
	const map: ThemeMap = {
		...THEME_MAP,
		selectionDim: mix("selectedBg", "toolPendingBg", 0.5),
		button: mix("toolPendingBg", "selectedBg", 0.5),
	};
	const source: ThemeSource = {
		...fakeTheme(),
		getBgAnsi: (token) =>
			token === "selectedBg" ? "\x1b[48;2;1;2;3m" : "\x1b[49m",
	};
	const resolved = resolveTheme(source, map);
	assert.equal(
		resolved.selectionDim,
		"#010203",
		"the other end is the terminal's: keep this one",
	);
	assert.equal(resolved.button, TERMINAL_DEFAULT, "nothing to start from");
});

test("resolved values convert to terminal colours, and nothing else does", () => {
	assert.deepEqual(toTerminalColor("#102030"), {
		kind: "rgb",
		r: 16,
		g: 32,
		b: 48,
	});
	assert.deepEqual(toTerminalColor("ansi:0"), { kind: "indexed", index: 0 });
	assert.deepEqual(toTerminalColor("ansi:255"), {
		kind: "indexed",
		index: 255,
	});
	for (const other of [
		"ansi:256",
		"ansi:-1",
		"ansi:",
		"red",
		"#12345678",
		TERMINAL_DEFAULT,
		TERMINAL_INVERSE,
		"#102030+faint",
	]) {
		assert.equal(toTerminalColor(other), undefined, other);
	}
	assert.deepEqual(splitFaint("#102030+faint"), {
		color: "#102030",
		faint: true,
	});
	assert.deepEqual(splitFaint("ansi:8"), { color: "ansi:8", faint: false });
});
