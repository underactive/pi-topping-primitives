/**
 * The mockup palette: its keys, the sentinel object converted mockups import as `theme`, and
 * the mockup's own hex values for parity runs.
 *
 * Contract:
 * - No imports and no module state; every export is frozen.
 * - The keys are the mockup's own eighteen, in its order, then every pi theme token that is
 *   not already one of them, named as pi names it and in pi's order (`THEME_TOKENS` in pi
 *   1.5.2, fifty-six tokens). Four token names are also mockup keys and keep the mockup's
 *   meaning: `accent`, `text` and `border` are drawn with the pi token of that role (see
 *   `map.ts`), and `muted` is the mockup's dimmest text, drawn with pi's `dim`; pi's own
 *   `muted` token is the mockup's `textDim`.
 * - `theme` holds no colours. Each value is `pi:<key>`, a sentinel the painter resolves
 *   through the theme the host was mounted with. Sentinels are distinct per key, so a mockup
 *   that compares two palette values (`color === theme.textDim`) still tells them apart.
 * - `MOCKUP_PALETTE` is what the mockup repo's `src/theme.ts` holds when its goldens are
 *   recorded, which is with pi's built-in dark theme selected (`parity/pi-agent` there).
 *   Keys that file does not define hold the dark theme's own resolved token. Mounting with it
 *   reproduces the colours OpenTUI paints, which is what the parity goldens were captured
 *   with. It is not what a pi session uses; see `resolveTheme`.
 */

/** The palette keys: the mockup's eighteen, then pi's theme tokens that are not among them. */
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
	"borderAccent",
	"borderMuted",
	"success",
	"error",
	"warning",
	"dim",
	"thinkingText",
	"scrollbarTrack",
	"scrollbarThumb",
	"selectedBg",
	"searchMatchBg",
	"searchMatchText",
	"userMessageBg",
	"userMessageText",
	"customMessageBg",
	"customMessageText",
	"customMessageLabel",
	"toolPendingBg",
	"toolSuccessBg",
	"toolErrorBg",
	"toolTitle",
	"toolOutput",
	"mdHeading",
	"mdLink",
	"mdLinkUrl",
	"mdCode",
	"mdCodeBlock",
	"mdCodeBlockBorder",
	"mdQuote",
	"mdQuoteBorder",
	"mdHr",
	"mdListBullet",
	"toolDiffAdded",
	"toolDiffRemoved",
	"toolDiffContext",
	"syntaxComment",
	"syntaxKeyword",
	"syntaxFunction",
	"syntaxVariable",
	"syntaxString",
	"syntaxNumber",
	"syntaxType",
	"syntaxOperator",
	"syntaxPunctuation",
	"thinkingOff",
	"thinkingMinimal",
	"thinkingLow",
	"thinkingMedium",
	"thinkingHigh",
	"thinkingXhigh",
	"thinkingMax",
	"bashMode",
] as const);

export type PaletteKey = (typeof PALETTE_KEYS)[number];

/** One string per palette key. */
export type Palette = Readonly<Record<PaletteKey, string>>;

/** What a sentinel starts with. The rest is the palette key. */
export const SENTINEL_PREFIX = "pi:";

/** The palette converted mockups import: sentinels, resolved when a frame is painted. */
export const theme: Palette = Object.freeze(
	Object.fromEntries(
		PALETTE_KEYS.map((key) => [key, `${SENTINEL_PREFIX}${key}`]),
	) as Record<PaletteKey, string>,
);

/**
 * The mockup's palette as its goldens are recorded: Tokyo Night for the mockup's own colours,
 * pi's built-in dark theme for the ones it reads from pi, and the dark theme's resolved hex
 * for every other pi token.
 */
export const MOCKUP_PALETTE: Palette = Object.freeze({
	backdrop: "#0f0f14",
	// `src/theme.ts`: pi's `toolPendingBg` at half brightness.
	panel: "#1a1c1d",
	button: "#24283b",
	selection: "#2e3c64",
	selectionDim: "#232433",
	// `src/theme.ts`: pi's `borderMuted`.
	border: "#768186",
	// `src/theme.ts`: pi's `mdHeading`.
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
	borderAccent: "#a08ed5",
	borderMuted: "#768186",
	success: "#68b78d",
	error: "#ea7f81",
	warning: "#cd9a22",
	dim: "#7e888e",
	thinkingText: "#96a0a4",
	scrollbarTrack: "#484e52",
	scrollbarThumb: "#97a0a5",
	selectedBg: "#213b49",
	searchMatchBg: "#4e2f1b",
	searchMatchText: "#9da5a9",
	userMessageBg: "#213b49",
	userMessageText: "#dee0e1",
	customMessageBg: "#3a3055",
	customMessageText: "#9da5a9",
	customMessageLabel: "#a798d7",
	toolPendingBg: "#34383a",
	toolSuccessBg: "#254131",
	toolErrorBg: "#5b282a",
	toolTitle: "#dee0e1",
	toolOutput: "#9da5a9",
	mdHeading: "#cd9a22",
	mdLink: "#69add0",
	mdLinkUrl: "#9da5a9",
	mdCode: "#a798d7",
	mdCodeBlock: "#68b78d",
	mdCodeBlockBorder: "#9da5a9",
	mdQuote: "#9da5a9",
	mdQuoteBorder: "#9da5a9",
	mdHr: "#9da5a9",
	mdListBullet: "#a798d7",
	toolDiffAdded: "#68b78d",
	toolDiffRemoved: "#ea7f81",
	toolDiffContext: "#9da5a9",
	syntaxComment: "#9da5a9",
	syntaxKeyword: "#69add0",
	syntaxFunction: "#cd9a22",
	syntaxVariable: "#5db3ba",
	syntaxString: "#de8d5a",
	syntaxNumber: "#68b78d",
	syntaxType: "#a798d7",
	syntaxOperator: "#9da5a9",
	syntaxPunctuation: "#9da5a9",
	thinkingOff: "#6c767b",
	thinkingMinimal: "#68808d",
	thinkingLow: "#5489a4",
	thinkingMedium: "#6185cc",
	thinkingHigh: "#9776e5",
	thinkingXhigh: "#de54c1",
	thinkingMax: "#fe5462",
	bashMode: "#5eb286",
});
