/**
 * Text measurement and wrapping for `<text>`, in terminal columns.
 *
 * Contract:
 * - Pure functions. The module-level values are constant tables and an `Intl.Segmenter`,
 *   which holds no state between calls.
 * - Widths come from pi-tui's `visibleWidth`, so a glyph is as wide here as pi-tui will
 *   later assume when it composites the line.
 * - Control characters other than the line break never reach a cell. A tab becomes two
 *   spaces, the two columns OpenTUI gives it; every other one becomes a space. A string
 *   from a user's settings can carry an escape sequence, and painting it raw would move the
 *   cursor or recolour the rest of the screen.
 * - Wrapping is OpenTUI 0.8.3's word wrap, taken from its native core (`utf8.zig` for where
 *   a line may break, `text-buffer-view.zig` for how pieces and whitespace are placed) and
 *   checked against its frames in `tests/fixtures/opentui-wrap.json`. `wrapWords` states the
 *   rule.
 */
import { visibleWidth } from "@earendil-works/pi-tui";
import type { HostElement } from "./tree.js";

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Every control character except the line break. */
const CONTROL_EXCEPT_NEWLINE = /[^\P{Cc}\n]/gu;
const CONTROL = /\p{Cc}/gu;

/** One grapheme and the columns it occupies. */
export interface Glyph {
	readonly text: string;
	readonly width: number;
}

/** The string a `<text>` shows: its direct string children, joined. */
export function textOf(node: HostElement): string {
	let text = "";
	for (const child of node.children) {
		if (child.kind === "#text" && !child.hidden) text += child.text;
	}
	return text.replaceAll("\t", "  ").replace(CONTROL_EXCEPT_NEWLINE, " ");
}

/** A single-line label such as a border title, with every control character made a space. */
export function singleLine(text: string): string {
	return text.replace(CONTROL, " ");
}

/** Split `text` into graphemes, those that occupy no column included. */
function graphemesOf(text: string): Glyph[] {
	const graphemes: Glyph[] = [];
	for (const { segment } of GRAPHEMES.segment(text)) {
		graphemes.push({ text: segment, width: visibleWidth(segment) });
	}
	return graphemes;
}

/** Split `text` into glyphs, dropping graphemes that occupy no column. */
export function glyphsOf(text: string): Glyph[] {
	return graphemesOf(text).filter((glyph) => glyph.width > 0);
}

/**
 * The size a `<text>` asks layout for: its widest line and its line count, before any
 * wrapping. An empty `<text>` is one column wide, as it is in OpenTUI.
 */
export function naturalSize(text: string): { width: number; height: number } {
	const lines = text.split("\n");
	return {
		width: Math.max(1, ...lines.map((line) => visibleWidth(line))),
		height: lines.length,
	};
}

/** Characters a line may end after, the character staying on that line. */
const BREAK_AFTER =
	"-/\\.,;:!?()[]{}\u00ad\u2010\u3001\u3002\uff01\uff0c\uff1a\uff1f";

/** Han, kana and Hangul: the scripts OpenTUI lets a line break inside without a space. */
const CJK_WORD_RANGES: readonly (readonly [number, number])[] = Object.freeze([
	[0x1100, 0x11ff],
	[0x3040, 0x309f],
	[0x30a0, 0x30ff],
	[0x3130, 0x318f],
	[0x31f0, 0x31ff],
	[0x3400, 0x4dbf],
	[0x4e00, 0x9fff],
	[0xa960, 0xa97f],
	[0xac00, 0xd7af],
	[0xd7b0, 0xd7ff],
	[0xf900, 0xfaff],
	[0xff66, 0xff9d],
	[0x20000, 0x2a6df],
	[0x2a700, 0x2b73f],
	[0x2b740, 0x2b81f],
	[0x2b820, 0x2ceaf],
	[0x2ceb0, 0x2ebef],
	[0x2ebf0, 0x2ee5d],
	[0x2f800, 0x2fa1f],
] as const);

/** Marks that may follow a CJK character but never start a line: voicing marks and dots. */
const NEVER_STARTS_A_LINE: readonly number[] = Object.freeze([
	0x3099, 0x309a, 0x30a0, 0x30fb,
]);

/** Whitespace to the wrapper: the only characters it may leave out. */
function isWrapSpace(codePoint: number): boolean {
	return (
		codePoint === 0x20 ||
		codePoint === 0x09 ||
		codePoint === 0xa0 ||
		codePoint === 0x1680 ||
		// En quad to hair space, then the zero-width space.
		(codePoint >= 0x2000 && codePoint <= 0x200b) ||
		codePoint === 0x202f ||
		codePoint === 0x205f ||
		codePoint === 0x3000
	);
}

/**
 * What a grapheme is to the wrapper: whitespace, a character the line may end after, or
 * part of a word. Only a grapheme that is whitespace throughout counts as whitespace; a
 * space carrying a combining mark is kept, and the line may end after it.
 */
function roleOf(grapheme: string): "space" | "break" | "word" {
	let spaces = 0;
	let others = 0;
	let breaks = false;
	for (const char of grapheme) {
		if (isWrapSpace(char.codePointAt(0) ?? 0)) spaces += 1;
		else {
			others += 1;
			if (BREAK_AFTER.includes(char)) breaks = true;
		}
	}
	if (spaces > 0) return others === 0 ? "space" : "break";
	return breaks ? "break" : "word";
}

/** The script class of a grapheme's first character, for breaks that need no space. */
function wordClassOf(grapheme: string): "ascii" | "cjk" | "other" {
	const codePoint = grapheme.codePointAt(0) ?? 0;
	if (codePoint < 0x80) return /^\w/.test(grapheme) ? "ascii" : "other";
	if (codePoint < 0x1100) return "other";
	return CJK_WORD_RANGES.some(
		([first, last]) => codePoint >= first && codePoint <= last,
	)
		? "cjk"
		: "other";
}

/**
 * Whether a line may break between two graphemes of a word: where an ASCII word character
 * meets a CJK one, and between two CJK characters.
 */
function breaksBetween(glyph: Glyph, next: Glyph | undefined): boolean {
	if (next === undefined) return false;
	const here = wordClassOf(glyph.text);
	const there = wordClassOf(next.text);
	if (here === "cjk" && there === "cjk") {
		return (
			glyph.width > 0 &&
			!NEVER_STARTS_A_LINE.includes(next.text.codePointAt(0) ?? 0)
		);
	}
	return (
		(here === "cjk" && there === "ascii") ||
		(here === "ascii" && there === "cjk")
	);
}

/** Wrap one line of text that is wider than `width`, appending the result to `lines`. */
function wrapParagraph(
	paragraph: string,
	width: number,
	lines: string[],
): void {
	const first = lines.length;
	let line = "";
	let used = 0;
	const commit = (): void => {
		lines.push(line);
		line = "";
		used = 0;
	};
	// A piece that fits in what is left of the line goes there. One that does not starts the
	// next line, and when it is wider than a whole line it is cut at the column limit. A
	// glyph wider than the whole line still has to go somewhere: alone on its own line.
	const place = (piece: readonly Glyph[], pieceWidth: number): void => {
		if (used > 0 && pieceWidth > 0 && used + pieceWidth > width) commit();
		for (const glyph of piece) {
			if (used > 0 && glyph.width > 0 && used + glyph.width > width) commit();
			line += glyph.text;
			used += glyph.width;
		}
	};

	let piece: Glyph[] = [];
	let pieceWidth = 0;
	const flush = (): void => {
		place(piece, pieceWidth);
		piece = [];
		pieceWidth = 0;
	};
	// Until the first word, whitespace is the line's indentation and wraps like a word.
	let indentation = true;
	const graphemes = graphemesOf(paragraph);
	for (const [index, glyph] of graphemes.entries()) {
		const role = roleOf(glyph.text);
		if (role === "space") {
			flush();
			// A zero-width space only marks where the line may break.
			if (glyph.width === 0) continue;
			if (indentation) place([glyph], glyph.width);
			else if (used + glyph.width > width) {
				// It does not fit: the line ends here and the space is left out.
				if (used > 0) commit();
			} else if (used > 0) {
				line += glyph.text;
				used += glyph.width;
			}
			// Otherwise it would start a line, which later whitespace never does.
			continue;
		}
		indentation = false;
		piece.push(glyph);
		pieceWidth += glyph.width;
		if (role === "break" || breaksBetween(glyph, graphemes[index + 1])) flush();
	}
	flush();
	// Whitespace that ended the last line and was dropped leaves nothing to add.
	if (line !== "" || lines.length === first) lines.push(line);
}

/**
 * Wrap `text` to `width` columns the way OpenTUI 0.8.3 does. Explicit line breaks are
 * kept, and a line that fits is left alone. `text` is what `textOf` returns.
 *
 * A line that is too wide is cut into pieces. A piece ends after each of
 * `- / \ . , ; : ! ? ( ) [ ] { }` (and the soft hyphen, the hyphen U+2010, the ideographic
 * comma and full stop, and the fullwidth `！ ， ： ？`), where an ASCII word character
 * (a letter, a digit or `_`) meets a CJK one, and between two CJK characters. Whitespace
 * separates pieces and is placed one character at a time:
 * - A piece that fits in what is left of the line goes there. One that does not starts the
 *   next line. One wider than a whole line starts the next line and is cut at the column
 *   limit.
 * - Whitespace before the line's first word is indentation: content, which wraps.
 * - Whitespace after that never starts a line and never adds one. When it does not fit, it
 *   ends the line and is left out, with the rest of its run. So `"not active "` in ten
 *   columns is the one line `"not active"`, and a trailing space costs no row.
 */
export function wrapWords(text: string, width: number): string[] {
	const lines: string[] = [];
	for (const paragraph of text.split("\n")) {
		if (visibleWidth(paragraph) <= width) lines.push(paragraph);
		else wrapParagraph(paragraph, width, lines);
	}
	return lines;
}
