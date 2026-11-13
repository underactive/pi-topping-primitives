/**
 * The mockup palette: its eighteen keys, the sentinel object converted mockups import as
 * `theme`, and the mockup's own hex values for parity runs.
 *
 * Contract:
 * - No imports and no module state; every export is frozen.
 * - `theme` holds no colours. Each value is `pi:<key>`, a sentinel the painter resolves
 *   through the theme the host was mounted with. Sentinels are distinct per key, so a mockup
 *   that compares two palette values (`color === theme.textDim`) still tells them apart.
 * - `MOCKUP_PALETTE` is the mockup repo's `src/theme.ts`, key for key. Mounting with it
 *   reproduces the colours OpenTUI paints, which is what the parity goldens were captured
 *   with. It is not what a pi session uses; see `resolveTheme`.
 */

/** The palette keys, in the mockup's own order. */
export const PALETTE_KEYS = Object.freeze([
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
] as const);

export type PaletteKey = (typeof PALETTE_KEYS)[number];

/** One string per palette key. */
export type Palette = Readonly<Record<PaletteKey, string>>;

/** What a sentinel starts with. The rest is the palette key. */
export const SENTINEL_PREFIX = "pi:";

/** The palette converted mockups import: sentinels, resolved when a frame is painted. */
export const theme: Palette = Object.freeze({
	backdrop: "pi:backdrop",
	panel: "pi:panel",
	button: "pi:button",
	selection: "pi:selection",
	selectionDim: "pi:selectionDim",
	border: "pi:border",
	borderFocus: "pi:borderFocus",
	text: "pi:text",
	textDim: "pi:textDim",
	muted: "pi:muted",
	offChip: "pi:offChip",
	accent: "pi:accent",
	cyan: "pi:cyan",
	green: "pi:green",
	yellow: "pi:yellow",
	red: "pi:red",
	magenta: "pi:magenta",
	ink: "pi:ink",
});

/** The mockup's Tokyo Night palette, for parity runs against OpenTUI goldens. */
export const MOCKUP_PALETTE: Palette = Object.freeze({
	backdrop: "#0f0f14",
	panel: "#1a1b26",
	button: "#24283b",
	selection: "#2e3c64",
	selectionDim: "#232433",
	border: "#3b4261",
	borderFocus: "#7aa2f7",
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
