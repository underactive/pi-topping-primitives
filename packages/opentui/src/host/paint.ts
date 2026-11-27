/**
 * Paints a laid-out host tree into a grid of terminal cells, the way OpenTUI paints its
 * buffer.
 *
 * Contract:
 * - One cell is one terminal column. A glyph two columns wide takes two cells: the first
 *   holds the glyph, the second holds `""` with the same style. A glyph is never left half
 *   covered or half clipped; the half that would remain becomes a space.
 * - A box with a background fills its rectangle with spaces first, so it hides whatever was
 *   painted under it. `"transparent"` (or no `backgroundColor`) fills nothing.
 *   `TERMINAL_DEFAULT` fills and leaves the cells with no background colour.
 * - A border and its title take the border colour, keep the background already in the cell
 *   and clear the attributes. The title starts two columns in and is left out entirely when
 *   it is wider than the box minus four columns.
 * - `overflow: "hidden"` clips children to the box's inner rectangle (inside the border).
 *   Children are painted in `zIndex` order, then document order.
 * - A `<text>` wraps at the width layout gave it and shows as many lines as its height.
 *   Its `bg` only covers the glyphs it paints.
 * - An unpainted cell is a space with the default foreground, no background and no
 *   attributes, which is what an OpenTUI buffer starts as.
 * - `TERMINAL_INVERSE` as a foreground is carried through painting and settled last: the
 *   finished cell has the reverse-video attribute, the cell's background as its foreground
 *   and no background.
 * - A foreground that resolves to a faint colour adds the DIM attribute to the cells it
 *   paints, which is how pi itself draws a faint theme token.
 */
import { TextAttributes } from "../core/index.js";
import {
	type ResolvedTheme,
	resolveColor,
	splitFaint,
	TERMINAL_DEFAULT,
	TERMINAL_INVERSE,
} from "../theme/resolve.js";
import type { YogaNode } from "./layout.js";
import { type Glyph, glyphsOf, singleLine, textOf, wrapWords } from "./text.js";
import { type HostElement, visibleElements } from "./tree.js";

/** One terminal cell of a finished frame. */
export interface Cell {
	/** The glyph, or `""` for the second column of a wide glyph. */
	ch: string;
	/**
	 * Foreground: lowercase `#rrggbb`, or `ansi:<index>` when a pi theme names a terminal
	 * palette colour. Absent for the terminal's default.
	 */
	fg?: string;
	/** Background, in the same forms. Absent for the terminal's default. */
	bg?: string;
	/** `TextAttributes` bits. */
	attrs: number;
}

/** A cell while painting: `fg` may still be `TERMINAL_INVERSE`. */
interface Slot {
	ch: string;
	fg: string | undefined;
	bg: string | undefined;
	attrs: number;
}

/** What one write changes: `undefined` keeps the cell's value, `null` clears it. */
interface Style {
	readonly fg?: string | null;
	readonly bg?: string | null;
	readonly attrs?: number;
}

interface Rect {
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
}

/** An element's painted outer rectangle, clipping and ancestor at publication time. */
export interface HitNode {
	readonly element: HostElement;
	readonly rect: Rect;
	readonly clip: Rect;
	readonly parent: HitNode | undefined;
}

/** The cells and hit geometry produced together before the Yoga tree is freed. */
export interface PaintedFrame {
	readonly cells: Cell[][];
	readonly hits: readonly HitNode[];
	readonly width: number;
	readonly height: number;
}

interface Surface {
	readonly grid: Slot[][];
	readonly theme: ResolvedTheme;
	/** Foreground for text and borders that set none, and for filled cells. */
	readonly defaultInk: Ink;
}

/** OpenTUI's default foreground. */
const OPENTUI_FOREGROUND = "#ffffff";

const BORDERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
	rounded: Object.freeze(["╭", "╮", "╰", "╯", "─", "│"]),
	single: Object.freeze(["┌", "┐", "└", "┘", "─", "│"]),
	double: Object.freeze(["╔", "╗", "╚", "╝", "═", "║"]),
	heavy: Object.freeze(["┏", "┓", "┗", "┛", "━", "┃"]),
});
const DEFAULT_BORDER = "single";

function meet(a: Rect, b: Rect): Rect {
	const x = Math.max(a.x, b.x);
	const y = Math.max(a.y, b.y);
	return {
		x,
		y,
		w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x),
		h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y),
	};
}

function contains(rect: Rect, x: number, y: number): boolean {
	return (
		x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h
	);
}

/** A foreground to write: a colour or the inverse marker, `null` for the terminal default. */
interface Ink {
	readonly color: string | null;
	/** Drawn with the DIM attribute, as pi draws a faint theme token. */
	readonly faint: boolean;
}

/** A colour prop as a foreground write, or `undefined` when it sets none. */
function foreground(value: unknown, theme: ResolvedTheme): Ink | undefined {
	const resolved = resolveColor(value, theme);
	if (resolved === undefined) return undefined;
	const { color, faint } = splitFaint(resolved);
	return { color: color === TERMINAL_DEFAULT ? null : color, faint };
}

/**
 * A colour prop as a background write. Reverse video and faintness have no meaning there:
 * the first clears the background, the second is dropped.
 */
function background(value: unknown, theme: ResolvedTheme) {
	const resolved = resolveColor(value, theme);
	if (resolved === undefined) return undefined;
	const { color } = splitFaint(resolved);
	return color === TERMINAL_DEFAULT || color === TERMINAL_INVERSE
		? null
		: color;
}

/** Write one cell. Returns without writing outside the clip or the grid. */
function setSlot(
	grid: Slot[][],
	clip: Rect,
	x: number,
	y: number,
	ch: string,
	style: Style,
): void {
	if (!contains(clip, x, y)) return;
	const row = grid[y];
	const old = row?.[x];
	if (row === undefined || old === undefined) return;

	// Overwriting one half of a wide glyph leaves the other half without a partner.
	if (old.ch === "") {
		const lead = row[x - 1];
		if (lead !== undefined) lead.ch = " ";
	}
	const follower = row[x + 1];
	if (follower !== undefined && follower.ch === "") follower.ch = " ";

	row[x] = {
		ch,
		fg: style.fg === undefined ? old.fg : (style.fg ?? undefined),
		bg: style.bg === undefined ? old.bg : (style.bg ?? undefined),
		attrs: style.attrs ?? old.attrs,
	};
}

/** Whether every column of a glyph at `x` can be written. */
function fits(
	grid: Slot[][],
	clip: Rect,
	x: number,
	y: number,
	width: number,
): boolean {
	const row = grid[y];
	if (row === undefined) return false;
	for (let column = x; column < x + width; column += 1) {
		if (!contains(clip, column, y) || row[column] === undefined) return false;
	}
	return true;
}

/** Write a glyph at `x`. A wide glyph that does not fit whole becomes spaces. */
function writeGlyph(
	grid: Slot[][],
	clip: Rect,
	x: number,
	y: number,
	glyph: Glyph,
	style: Style,
): void {
	if (glyph.width === 1) {
		setSlot(grid, clip, x, y, glyph.text, style);
		return;
	}
	const whole = fits(grid, clip, x, y, glyph.width);
	for (let offset = 0; offset < glyph.width; offset += 1) {
		const ch = whole ? (offset === 0 ? glyph.text : "") : " ";
		setSlot(grid, clip, x + offset, y, ch, style);
	}
}

function paintText(
	surface: Surface,
	element: HostElement,
	rect: Rect,
	clip: Rect,
): void {
	const { grid, theme } = surface;
	const fg = foreground(element.props.fg, theme) ?? surface.defaultInk;
	const attributes =
		typeof element.props.attributes === "number"
			? element.props.attributes
			: TextAttributes.NONE;
	const style: Style = {
		fg: fg.color,
		bg: background(element.props.bg, theme),
		attrs: fg.faint ? attributes | TextAttributes.DIM : attributes,
	};
	const right = rect.x + rect.w;
	const lines = wrapWords(textOf(element), Math.max(1, rect.w));
	for (let index = 0; index < Math.min(lines.length, rect.h); index += 1) {
		const y = rect.y + index;
		let x = rect.x;
		for (const glyph of glyphsOf(lines[index] ?? "")) {
			if (x >= right) break;
			if (x + glyph.width > right) {
				// The text's own edge cuts a wide glyph: blank what is left of the line.
				for (; x < right; x += 1) setSlot(grid, clip, x, y, " ", style);
				break;
			}
			writeGlyph(grid, clip, x, y, glyph, style);
			x += glyph.width;
		}
	}
}

function paintFill(
	surface: Surface,
	rect: Rect,
	clip: Rect,
	bg: string | null,
): void {
	const style: Style = {
		fg: surface.defaultInk.color,
		bg,
		attrs: TextAttributes.NONE,
	};
	const area = meet(clip, rect);
	for (let y = area.y; y < area.y + area.h; y += 1) {
		for (let x = area.x; x < area.x + area.w; x += 1) {
			setSlot(surface.grid, clip, x, y, " ", style);
		}
	}
}

function paintBorder(
	surface: Surface,
	element: HostElement,
	rect: Rect,
	clip: Rect,
): void {
	const { grid, theme } = surface;
	const { props } = element;
	const name =
		typeof props.borderStyle === "string" &&
		Object.hasOwn(BORDERS, props.borderStyle)
			? props.borderStyle
			: DEFAULT_BORDER;
	const [topLeft, topRight, bottomLeft, bottomRight, horizontal, vertical] =
		BORDERS[name] ?? [];
	const fg = foreground(props.borderColor, theme) ?? surface.defaultInk;
	const style: Style = {
		fg: fg.color,
		attrs: fg.faint ? TextAttributes.DIM : TextAttributes.NONE,
	};
	const put = (x: number, y: number, ch: string | undefined) => {
		if (ch !== undefined) setSlot(grid, clip, x, y, ch, style);
	};

	const right = rect.x + rect.w - 1;
	const bottom = rect.y + rect.h - 1;
	for (let x = rect.x + 1; x < right; x += 1) {
		put(x, rect.y, horizontal);
		put(x, bottom, horizontal);
	}
	for (let y = rect.y + 1; y < bottom; y += 1) {
		put(rect.x, y, vertical);
		put(right, y, vertical);
	}
	put(rect.x, rect.y, topLeft);
	put(right, rect.y, topRight);
	put(rect.x, bottom, bottomLeft);
	put(right, bottom, bottomRight);

	if (typeof props.title !== "string" || props.title === "") return;
	const title = glyphsOf(singleLine(props.title));
	const titleWidth = title.reduce((sum, glyph) => sum + glyph.width, 0);
	if (titleWidth === 0 || titleWidth > rect.w - 4) return;
	let x = rect.x + 2;
	for (const glyph of title) {
		writeGlyph(grid, clip, x, rect.y, glyph, style);
		x += glyph.width;
	}
}

function paintElement(
	surface: Surface,
	element: HostElement,
	node: YogaNode,
	originX: number,
	originY: number,
	clip: Rect,
	hits: HitNode[],
	parent: HitNode | undefined,
): void {
	const layout = node.getComputedLayout();
	const rect: Rect = {
		x: originX + layout.left,
		y: originY + layout.top,
		w: layout.width,
		h: layout.height,
	};
	const hit: HitNode = { element, rect, clip, parent };
	hits.push(hit);
	if (element.kind === "text") {
		paintText(surface, element, rect, clip);
		return;
	}

	const { props } = element;
	const bg = background(props.backgroundColor, surface.theme);
	if (bg !== undefined) paintFill(surface, rect, clip, bg);
	const bordered = Boolean(props.border);
	if (bordered && rect.w >= 2 && rect.h >= 2) {
		paintBorder(surface, element, rect, clip);
	}

	const inner =
		props.overflow === "hidden"
			? meet(
					clip,
					bordered
						? { x: rect.x + 1, y: rect.y + 1, w: rect.w - 2, h: rect.h - 2 }
						: rect,
				)
			: clip;
	const children = visibleElements(element).map((child, index) => ({
		child,
		index,
		z: typeof child.props.zIndex === "number" ? child.props.zIndex : 0,
	}));
	children.sort((a, b) => a.z - b.z || a.index - b.index);
	for (const { child, index } of children) {
		paintElement(
			surface,
			child,
			node.getChild(index),
			rect.x,
			rect.y,
			inner,
			hits,
			hit,
		);
	}
}

/**
 * Paint `frame`, laid out as `node`, into a new grid of `rows` by `width` cells.
 * `frame` is the box `withLayout` hands over; its own rectangle is the whole grid.
 */
export function paintFrame(
	frame: HostElement,
	node: YogaNode,
	width: number,
	rows: number,
	theme: ResolvedTheme,
): PaintedFrame {
	const defaultInk = foreground(
		theme.defaultForeground ?? OPENTUI_FOREGROUND,
		theme,
	) ?? { color: null, faint: false };
	const surface: Surface = {
		grid: Array.from({ length: rows }, () =>
			Array.from(
				{ length: width },
				(): Slot => ({
					ch: " ",
					fg: defaultInk.color ?? undefined,
					bg: undefined,
					attrs: TextAttributes.NONE,
				}),
			),
		),
		theme,
		defaultInk,
	};
	const hits: HitNode[] = [];
	paintElement(
		surface,
		frame,
		node,
		0,
		0,
		{ x: 0, y: 0, w: width, h: rows },
		hits,
		undefined,
	);
	return {
		cells: surface.grid.map((row) => row.map(settle)),
		hits,
		width,
		height: rows,
	};
}

/** Turn a painted slot into a finished cell, settling reverse video. */
function settle(slot: Slot): Cell {
	const cell: Cell = { ch: slot.ch, attrs: slot.attrs };
	if (slot.fg === TERMINAL_INVERSE) {
		cell.attrs |= TextAttributes.INVERSE;
		if (slot.bg !== undefined) cell.fg = slot.bg;
		return cell;
	}
	if (slot.fg !== undefined) cell.fg = slot.fg;
	if (slot.bg !== undefined) cell.bg = slot.bg;
	return cell;
}
