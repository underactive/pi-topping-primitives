/**
 * Turns the palette's sentinels into what a frame is painted with: once per pi theme
 * (`resolveTheme`) and once per colour prop (`resolveColor`).
 *
 * Contract:
 * - A resolved value is a lowercase `#rrggbb` string, `ansi:<0-255>` for a terminal palette
 *   index, `TERMINAL_DEFAULT` or `TERMINAL_INVERSE`. Any of the first three may end in
 *   `+faint`: as a foreground it is drawn with SGR 2. `MOCKUP_PALETTE` is a valid
 *   `ResolvedTheme` as it stands.
 * - `resolveTheme` paints a token the way pi paints it. pi's default theme is generated
 *   from what the terminal reports, and a terminal that reports nothing gets palette
 *   indexes, the terminal's default colours and faint text, which fit any background. Those
 *   only show in the escape sequences `theme.getFgAnsi()` and `theme.getBgAnsi()` return;
 *   `theme.colors` holds a guess for them (black for a default background, for instance),
 *   and painting the guess is unreadable when it is wrong. So the sequences are read first
 *   and `theme.colors` is the fallback, for a theme object that has no such methods and for
 *   `mix` rules, which need a colour to do arithmetic on.
 * - Only `colors` and `getColorMode()` are required, so a small double works in tests, and
 *   pi's `Theme` and its `theme` proxy fit as they are. A token the theme does not carry
 *   resolves to `TERMINAL_DEFAULT` instead of throwing, because the pi peer range is open.
 * - `resolveColor` never throws. A sentinel is looked up in the theme; any other string is a
 *   literal and passes through, so a mockup that passes `"#A798D7"` paints `#a798d7` under
 *   every theme. `"transparent"`, an unknown sentinel and a non-string all mean "not set".
 */

import type {
	ThemeBg,
	ThemeColor,
	ThemeToken,
} from "@earendil-works/pi-coding-agent";
import {
	type Color,
	colorToHex,
	indexedColor,
	mixColors,
	parseColor,
	type TerminalColorMode,
} from "@earendil-works/pi-tui";
import { THEME_MAP, type ThemeMap, type ThemeRule } from "./map.js";
import { PALETTE_KEYS, type PaletteKey, SENTINEL_PREFIX } from "./palette.js";

/** Resolved value: the terminal's own default colour for the slot it is used in. */
export const TERMINAL_DEFAULT = "terminal:default";

/** Resolved value: as a foreground, reverse video with the cell's background as foreground. */
export const TERMINAL_INVERSE = "terminal:inverse";

const FAINT_SUFFIX = "+faint";
const INDEX_PREFIX = "ansi:";

/** A palette with every sentinel resolved, plus how to emit it. */
export interface ResolvedTheme extends Readonly<Record<PaletteKey, string>> {
	/** How colours are written as ANSI. Truecolor when absent. */
	readonly colorMode?: TerminalColorMode;
	/**
	 * What a `<text>` with no `fg`, a border with no `borderColor` and an unpainted cell use as
	 * foreground. OpenTUI's own default, `#ffffff`, when absent; `resolveTheme` sets
	 * `TERMINAL_DEFAULT` so a light terminal does not get white text.
	 */
	readonly defaultForeground?: string;
}

/** The members of pi's `Theme` that `resolveTheme` reads. The two sequence getters are optional. */
export interface ThemeSource {
	readonly colors: Readonly<Partial<Record<ThemeToken, Color>>>;
	getColorMode(): TerminalColorMode;
	/** The escape sequence pi opens a foreground token with. */
	getFgAnsi?(token: ThemeColor): string;
	/** The escape sequence pi opens a background token with. */
	getBgAnsi?(token: ThemeBg): string;
}

/** pi names every background token `...Bg` and no foreground token so. */
function isBackgroundToken(token: ThemeToken): token is ThemeBg {
	return token.endsWith("Bg");
}

/**
 * Read one of pi's own colour sequences: a palette index, a truecolor triple or the
 * terminal default, optionally followed by SGR 2. The patterns leave the escape character
 * out; the rest of the sequence is specific enough.
 */
function parseSequence(sequence: string): string | undefined {
	const faint = /\[2m/.test(sequence) ? FAINT_SUFFIX : "";
	const index = /\[[34]8;5;(\d+)m/.exec(sequence);
	if (index) return `${INDEX_PREFIX}${index[1]}${faint}`;
	const rgb = /\[[34]8;2;(\d+);(\d+);(\d+)m/.exec(sequence);
	if (rgb) {
		const channels = rgb
			.slice(1, 4)
			.map((channel) => Number(channel).toString(16).padStart(2, "0"));
		return `#${channels.join("")}${faint}`;
	}
	if (/\[[34]9m/.test(sequence)) return `${TERMINAL_DEFAULT}${faint}`;
	return undefined;
}

/** What pi paints for `token`: from its escape sequence when the theme has one, else from `colors`. */
function tokenValue(source: ThemeSource, token: ThemeToken): string {
	try {
		const sequence = isBackgroundToken(token)
			? source.getBgAnsi?.(token)
			: source.getFgAnsi?.(token);
		const parsed = sequence === undefined ? undefined : parseSequence(sequence);
		if (parsed !== undefined) return parsed;
	} catch {
		// pi throws for a token it does not know; `colors` decides below.
	}
	const color = source.colors[token];
	if (color === undefined) return TERMINAL_DEFAULT;
	return color.kind === "indexed"
		? `${INDEX_PREFIX}${color.index}`
		: colorToHex(color);
}

function darkenHex(value: string, amount: number): string {
	const scale = 1 - amount;
	const channels = [1, 3, 5].map((offset) => {
		const channel = Number.parseInt(value.slice(offset, offset + 2), 16);
		return Math.round(channel * scale)
			.toString(16)
			.padStart(2, "0");
	});
	return `#${channels.join("")}`;
}

function resolveRule(rule: ThemeRule, source: ThemeSource): string {
	switch (rule.kind) {
		case "default":
			return TERMINAL_DEFAULT;
		case "inverse":
			return TERMINAL_INVERSE;
		case "token":
			return tokenValue(source, rule.token);
		case "mix": {
			// Mixing needs colours. An end pi paints as the terminal default has none, only a
			// guess, so it is not mixed: the result is the default, or the other end untouched.
			const from = splitFaint(tokenValue(source, rule.from)).color;
			if (from === TERMINAL_DEFAULT) return TERMINAL_DEFAULT;
			const toward = splitFaint(tokenValue(source, rule.toward)).color;
			const fromColor = source.colors[rule.from];
			const towardColor = source.colors[rule.toward];
			if (
				toward === TERMINAL_DEFAULT ||
				fromColor === undefined ||
				towardColor === undefined
			) {
				return from;
			}
			const amount = Math.min(1, Math.max(0, rule.amount));
			return colorToHex(mixColors(fromColor, towardColor, amount));
		}
		case "darken": {
			const original = tokenValue(source, rule.token);
			const { color, faint } = splitFaint(original);
			if (!HEX_LONG.test(color)) {
				return rule.fallback === undefined
					? original
					: normalizeLiteral(rule.fallback);
			}
			const amount = Number.isFinite(rule.amount)
				? Math.min(1, Math.max(0, rule.amount))
				: 0;
			return `${darkenHex(color, amount)}${faint ? FAINT_SUFFIX : ""}`;
		}
	}
}

/**
 * Resolve every palette key against a pi theme. `map` defaults to `THEME_MAP`; passing
 * another table is for trying a mapping out, not for per-dialog theming.
 */
export function resolveTheme(
	piTheme: ThemeSource,
	map: ThemeMap = THEME_MAP,
): ResolvedTheme {
	const resolved = {} as Record<PaletteKey, string>;
	for (const key of PALETTE_KEYS)
		resolved[key] = resolveRule(map[key], piTheme);
	return Object.freeze({
		...resolved,
		colorMode: piTheme.getColorMode(),
		defaultForeground: TERMINAL_DEFAULT,
	});
}

const HEX_LONG = /^#[0-9a-f]{6}$/;
const HEX_SHORT = /^#[0-9a-f]{3}$/;
const INDEXED = /^ansi:(\d{1,3})$/;

/** Split a resolved value into its colour and whether it is drawn faint. */
export function splitFaint(value: string): { color: string; faint: boolean } {
	return value.endsWith(FAINT_SUFFIX)
		? { color: value.slice(0, -FAINT_SUFFIX.length), faint: true }
		: { color: value, faint: false };
}

/**
 * A resolved colour as pi-tui's `Color`, for writing it as ANSI. `undefined` for anything
 * that is neither `#rrggbb` nor a palette index: the terminal default, or a literal this
 * package cannot write (a CSS colour name a mockup passed).
 */
export function toTerminalColor(value: string): Color | undefined {
	if (HEX_LONG.test(value)) return parseColor(value);
	const index = INDEXED.exec(value);
	if (index === null) return undefined;
	const number = Number(index[1]);
	return number <= 255 ? indexedColor(number) : undefined;
}

function normalizeLiteral(value: string): string {
	const lower = value.toLowerCase();
	if (HEX_SHORT.test(lower)) {
		return `#${[...lower.slice(1)].map((digit) => digit + digit).join("")}`;
	}
	return lower;
}

function isPaletteKey(key: string): key is PaletteKey {
	return (PALETTE_KEYS as readonly string[]).includes(key);
}

/**
 * Resolve one colour prop to a resolved value (see the module contract), or to another
 * literal lowercased as it came, which the ANSI writer skips. `undefined` when the prop
 * sets no colour.
 */
export function resolveColor(
	value: unknown,
	theme: ResolvedTheme,
): string | undefined {
	if (typeof value !== "string" || value === "" || value === "transparent") {
		return undefined;
	}
	if (!value.startsWith(SENTINEL_PREFIX)) return normalizeLiteral(value);
	const key = value.slice(SENTINEL_PREFIX.length);
	if (!isPaletteKey(key)) return undefined;
	const resolved = theme[key];
	return resolved === "transparent" ? undefined : normalizeLiteral(resolved);
}
