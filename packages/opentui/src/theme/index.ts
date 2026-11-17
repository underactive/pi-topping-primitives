/**
 * `@underactive/pi-topping-opentui/theme`: what a converted mockup imports in place of the
 * mockup repo's `theme` module, and what a host resolves it with.
 */
export {
	darken,
	mix,
	THEME_MAP,
	type ThemeMap,
	type ThemeRule,
	token,
} from "./map.js";
export {
	MOCKUP_PALETTE,
	PALETTE_KEYS,
	type Palette,
	type PaletteKey,
	theme,
} from "./palette.js";
export {
	type ResolvedTheme,
	resolveTheme,
	TERMINAL_DEFAULT,
	TERMINAL_INVERSE,
	type ThemeSource,
} from "./resolve.js";
