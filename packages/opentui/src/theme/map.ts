/**
 * How each mockup palette key is drawn in a pi session. This table is the one place to
 * change when a mapping looks wrong; nothing else in the package names a pi theme token.
 *
 * Contract:
 * - Type-only pi import, no module state, everything frozen.
 * - A rule is one of five kinds:
 *   - `token`: what pi paints for the theme token. Usually a colour; on a terminal that
 *     reports no colours it can be a palette index, the terminal's default, or either of
 *     those drawn faint. See `resolve.ts`.
 *   - `mix`: one token's colour moved `amount` (0 to 1) toward another's, mixed by pi-tui.
 *     An end that pi leaves to the terminal has no colour to mix and is left out.
 *   - `darken`: reduce a token's RGB channels by `amount`; if pi leaves it to the terminal
 *     or supplies only a palette index, use the optional fallback instead.
 *   - `default`: the terminal's own default colour. As a background it paints no colour but
 *     still covers what is underneath, so a popup panel hides the dialog behind it.
 *   - `inverse`: text drawn in the terminal's background colour. A cell with this as its
 *     foreground on background X is painted in reverse video with foreground X.
 *
 * Decisions recorded here:
 * - `cyan` and `magenta` have no semantic token in pi. `mdLink` and `mdCode` are pi's two
 *   "highlighted inline value" roles, which is how the mockups use those colours.
 * - `panel` is pi's `toolPendingBg` darkened by 20%, a shade below pi's own tool blocks.
 *   When that token is not an RGB colour (for example, a terminal-default or indexed
 *   colour), `#2b2d30` is painted instead. The mockup's `src/theme.ts` darkens it by half,
 *   so `MOCKUP_PALETTE.panel` is darker. `backdrop` stays `default`: pi sizes the overlay
 *   to the dialog, so there is no backdrop to draw around it.
 * - `border` is `borderMuted` and `borderFocus` is `mdHeading`, the tokens the mockup's
 *   `src/theme.ts` reads for them (it reads pi's theme through `src/piTheme.ts`). pi's
 *   `border` and `borderAccent` tokens are keys of their own.
 * - Every pi theme token that is not a mockup key is a key of the same name drawn with that
 *   token, so a mockup can name any pi colour. pi's `muted` token is the mockup's `textDim`;
 *   the mockup's `muted` is drawn with `dim`.
 * - `ink` is `inverse`. It is only ever text on a bright chip, and the terminal's background
 *   is the one dark colour that is right in every theme, light themes included.
 * - `selectionDim` (the selected row of a pane that does not have focus) is `toolPendingBg`.
 *   The plan proposed `selectedBg` mixed halfway toward the terminal's default background.
 *   pi's `Theme` does not expose that background: `theme.colors` only substitutes it for
 *   tokens a theme leaves empty, and nothing says which those are. Guessing it from
 *   `theme.appearance` paints a stripe darker than the terminal on every terminal whose
 *   background is not pure black. `toolPendingBg` is the neutral surface every pi theme
 *   defines to sit on the terminal background with readable text on top, so a focused
 *   selection is tinted and an unfocused one is grey, the convention list views use. To try
 *   a blend instead, replace the rule with `mix("selectedBg", "toolPendingBg", 0.5)`.
 */
import type { ThemeToken } from "@earendil-works/pi-coding-agent";
import type { PaletteKey } from "./palette.js";

/** One row of the mapping table. */
export type ThemeRule =
	| { readonly kind: "token"; readonly token: ThemeToken }
	| {
			readonly kind: "mix";
			readonly from: ThemeToken;
			readonly toward: ThemeToken;
			readonly amount: number;
	  }
	| {
			readonly kind: "darken";
			readonly token: ThemeToken;
			/** The fraction to remove from each RGB channel, from 0 (unchanged) to 1 (black). */
			readonly amount: number;
			/** Used if pi leaves the token to the terminal or represents it as an index. */
			readonly fallback?: string;
	  }
	| { readonly kind: "default" }
	| { readonly kind: "inverse" };

/** A rule for every palette key. */
export type ThemeMap = Readonly<Record<PaletteKey, ThemeRule>>;

/** The pi token's own colour. */
export function token(name: ThemeToken): ThemeRule {
	return Object.freeze({ kind: "token", token: name });
}

/** Darken a token by removing `amount` from each RGB channel; fallback handles non-RGB values. */
export function darken(
	name: ThemeToken,
	amount: number,
	fallback?: string,
): ThemeRule {
	return Object.freeze({
		kind: "darken",
		token: name,
		amount,
		...(fallback === undefined ? {} : { fallback }),
	});
}

/** `from` moved `amount` of the way toward `toward`; 0 is `from`, 1 is `toward`. */
export function mix(
	from: ThemeToken,
	toward: ThemeToken,
	amount: number,
): ThemeRule {
	return Object.freeze({ kind: "mix", from, toward, amount });
}

const TERMINAL_DEFAULT_RULE: ThemeRule = Object.freeze({ kind: "default" });
const INVERSE_RULE: ThemeRule = Object.freeze({ kind: "inverse" });

/** Mockup palette key to pi theme. */
export const THEME_MAP: ThemeMap = Object.freeze({
	backdrop: TERMINAL_DEFAULT_RULE,
	panel: darken("toolPendingBg", 0.2, "#2b2d30"),
	button: token("selectedBg"),
	selection: token("selectedBg"),
	selectionDim: token("toolPendingBg"),
	border: token("borderMuted"),
	borderFocus: token("mdHeading"),
	text: token("text"),
	textDim: token("muted"),
	muted: token("dim"),
	offChip: token("dim"),
	accent: token("accent"),
	cyan: token("mdLink"),
	green: token("success"),
	yellow: token("warning"),
	red: token("error"),
	magenta: token("mdCode"),
	ink: INVERSE_RULE,
	// pi's own tokens, each drawn as itself.
	borderAccent: token("borderAccent"),
	borderMuted: token("borderMuted"),
	success: token("success"),
	error: token("error"),
	warning: token("warning"),
	dim: token("dim"),
	thinkingText: token("thinkingText"),
	scrollbarTrack: token("scrollbarTrack"),
	scrollbarThumb: token("scrollbarThumb"),
	selectedBg: token("selectedBg"),
	searchMatchBg: token("searchMatchBg"),
	searchMatchText: token("searchMatchText"),
	userMessageBg: token("userMessageBg"),
	userMessageText: token("userMessageText"),
	customMessageBg: token("customMessageBg"),
	customMessageText: token("customMessageText"),
	customMessageLabel: token("customMessageLabel"),
	toolPendingBg: token("toolPendingBg"),
	toolSuccessBg: token("toolSuccessBg"),
	toolErrorBg: token("toolErrorBg"),
	toolTitle: token("toolTitle"),
	toolOutput: token("toolOutput"),
	mdHeading: token("mdHeading"),
	mdLink: token("mdLink"),
	mdLinkUrl: token("mdLinkUrl"),
	mdCode: token("mdCode"),
	mdCodeBlock: token("mdCodeBlock"),
	mdCodeBlockBorder: token("mdCodeBlockBorder"),
	mdQuote: token("mdQuote"),
	mdQuoteBorder: token("mdQuoteBorder"),
	mdHr: token("mdHr"),
	mdListBullet: token("mdListBullet"),
	toolDiffAdded: token("toolDiffAdded"),
	toolDiffRemoved: token("toolDiffRemoved"),
	toolDiffContext: token("toolDiffContext"),
	syntaxComment: token("syntaxComment"),
	syntaxKeyword: token("syntaxKeyword"),
	syntaxFunction: token("syntaxFunction"),
	syntaxVariable: token("syntaxVariable"),
	syntaxString: token("syntaxString"),
	syntaxNumber: token("syntaxNumber"),
	syntaxType: token("syntaxType"),
	syntaxOperator: token("syntaxOperator"),
	syntaxPunctuation: token("syntaxPunctuation"),
	thinkingOff: token("thinkingOff"),
	thinkingMinimal: token("thinkingMinimal"),
	thinkingLow: token("thinkingLow"),
	thinkingMedium: token("thinkingMedium"),
	thinkingHigh: token("thinkingHigh"),
	thinkingXhigh: token("thinkingXhigh"),
	thinkingMax: token("thinkingMax"),
	bashMode: token("bashMode"),
});
