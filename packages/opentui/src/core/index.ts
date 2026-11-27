/**
 * Stand-in for the parts of `@opentui/core` that converted mockups import outside their
 * entry files: the text attribute bits and the renderer type `useRenderer()` hands back.
 *
 * Contract:
 * - No imports and no module state. `TextAttributes` is frozen, and its values are OpenTUI's
 *   own bit values, so a mockup's `attributes: TextAttributes.BOLD | TextAttributes.DIM`
 *   means the same number here.
 * - `CliRenderer` is only the two members a mockup component can reach: `destroy()` and
 *   `closed`. Everything else on OpenTUI's renderer belongs to an entry file, and entry files
 *   are not converted.
 * - `MouseEvent` exposes only the common, supported fields of OpenTUI's mouse event.
 */

/** OpenTUI's text attribute bit flags. Combine with `|`. */
export const TextAttributes = Object.freeze({
	NONE: 0,
	BOLD: 1 << 0,
	DIM: 1 << 1,
	ITALIC: 1 << 2,
	UNDERLINE: 1 << 3,
	BLINK: 1 << 4,
	INVERSE: 1 << 5,
	HIDDEN: 1 << 6,
	STRIKETHROUGH: 1 << 7,
} as const);

/** The renderer handle a component gets from `useRenderer()`. */
export interface CliRenderer {
	/** Ask the host to close. Calls the host's `onExit` once and resolves `closed`. */
	destroy(): void;
	/** Resolves once `destroy()` was called or the host unmounted the tree. */
	readonly closed: Promise<void>;
}

/** The common subset of OpenTUI's event passed to supported mouse handlers. */
export interface MouseEvent {
	readonly type: "down" | "scroll";
	readonly button: number;
	/** Zero-based terminal-absolute cell coordinates. */
	readonly x: number;
	readonly y: number;
	/** The current handler's outer, terminal-absolute element origin. */
	readonly currentTarget: { readonly x: number; readonly y: number } | null;
	readonly modifiers: {
		readonly shift: boolean;
		readonly alt: boolean;
		readonly ctrl: boolean;
	};
	readonly scroll?: {
		readonly direction: "up" | "down";
		readonly delta: number;
	};
	stopPropagation(): void;
}
