/**
 * Writes finished cells as the ANSI lines a pi-tui `Component.render()` returns.
 *
 * Contract:
 * - A line is exactly as many columns wide as its row has cells. Every style change starts
 *   from a reset, and every line ends with one, so a line can be composited over or cut by
 *   pi-tui without leaking colour into its neighbours.
 * - Colours go through pi-tui's `foregroundAnsi` and `backgroundAnsi` with the theme's
 *   colour mode, so a 256-colour terminal gets palette indexes instead of truecolor
 *   sequences it would misread.
 * - A palette index a pi theme names is written as that index in either mode, so it stays
 *   the user's own palette colour. A colour that is neither hex nor an index (a CSS name a
 *   mockup passed, for instance) is not written; the cell keeps the terminal's default.
 * - `createAnsiWriter` returns a writer with its own cache of escape sequences. The cache
 *   belongs to the mount that created the writer, never to the module.
 */
import {
	backgroundAnsi,
	foregroundAnsi,
	type TerminalColorMode,
} from "@earendil-works/pi-tui";
import { TextAttributes } from "../core/index.js";
import { toTerminalColor } from "../theme/resolve.js";
import type { Cell } from "./paint.js";

const RESET = "\x1b[0m";
const MAX_CACHED_SEQUENCES = 4096;

/** Attribute bit to SGR parameter, in ascending SGR order. */
const ATTRIBUTE_CODES = Object.freeze([
	[TextAttributes.BOLD, 1],
	[TextAttributes.DIM, 2],
	[TextAttributes.ITALIC, 3],
	[TextAttributes.UNDERLINE, 4],
	[TextAttributes.BLINK, 5],
	[TextAttributes.INVERSE, 7],
	[TextAttributes.HIDDEN, 8],
	[TextAttributes.STRIKETHROUGH, 9],
] as const);

function styleSequence(cell: Cell, mode: TerminalColorMode): string {
	let sequence = "\x1b[0";
	for (const [bit, code] of ATTRIBUTE_CODES) {
		if (cell.attrs & bit) sequence += `;${code}`;
	}
	sequence += "m";
	const fg = cell.fg === undefined ? undefined : toTerminalColor(cell.fg);
	if (fg !== undefined) sequence += foregroundAnsi(fg, mode);
	const bg = cell.bg === undefined ? undefined : toTerminalColor(cell.bg);
	if (bg !== undefined) sequence += backgroundAnsi(bg, mode);
	return sequence;
}

/** Turns rows of cells into ANSI lines for one colour mode. */
export interface AnsiWriter {
	line(row: readonly Cell[]): string;
}

export function createAnsiWriter(mode: TerminalColorMode): AnsiWriter {
	const sequences = new Map<string, string>();
	return {
		line(row) {
			let out = "";
			let current = "";
			for (const cell of row) {
				const key = `${cell.attrs}|${cell.fg ?? ""}|${cell.bg ?? ""}`;
				if (key !== current) {
					let sequence = sequences.get(key);
					if (sequence === undefined) {
						// A tree that animates through colours must not grow the cache without end.
						if (sequences.size >= MAX_CACHED_SEQUENCES) sequences.clear();
						sequence = styleSequence(cell, mode);
						sequences.set(key, sequence);
					}
					out += sequence;
					current = key;
				}
				out += cell.ch;
			}
			return out + RESET;
		},
	};
}
