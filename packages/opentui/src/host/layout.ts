/**
 * Flexbox layout for the host tree, through Yoga, following OpenTUI's defaults.
 *
 * Contract:
 * - `flexGrow` defaults to 0. `flexShrink` defaults to 0 when `width` or `height` is a
 *   number and to 1 otherwise. Everything else is Yoga's own default.
 * - A `<text>` is sized from its content, not measured by Yoga: in a row its flex basis is
 *   its natural width, in a column its width is, and its height is its own line count. This
 *   reproduces how OpenTUI shrinks text inside a fixed-height row, which a Yoga measure
 *   function in yoga-layout 3.2.1 does not. The cost is that a `<text>` never grows taller
 *   when it wraps; see the README.
 * - A Yoga tree lives for one `withLayout` call. It is built from the host tree, handed to
 *   the callback and freed afterwards, also when the callback throws, so nothing is left to
 *   release when a mount goes away.
 * - `yoga` is the engine every mount in this copy of the package shares. `withLayout` takes
 *   the engine as an argument so a test can count what is created and freed.
 */
import {
	Align,
	Edge,
	FlexDirection,
	Justify,
	loadYoga,
	Overflow,
	PositionType,
	type Yoga,
	type Node as YogaNode,
} from "yoga-layout/load";
import { naturalSize, textOf } from "./text.js";
import { type HostElement, type HostProps, visibleElements } from "./tree.js";

export type { YogaNode };

/** The shared layout engine. Loading it compiles Yoga's WebAssembly once. */
export const yoga: Yoga = await loadYoga();

const ALIGN: Readonly<Record<string, Align>> = Object.freeze({
	"flex-start": Align.FlexStart,
	center: Align.Center,
	"flex-end": Align.FlexEnd,
	stretch: Align.Stretch,
	baseline: Align.Baseline,
	auto: Align.Auto,
});

const JUSTIFY: Readonly<Record<string, Justify>> = Object.freeze({
	"flex-start": Justify.FlexStart,
	center: Justify.Center,
	"flex-end": Justify.FlexEnd,
	"space-between": Justify.SpaceBetween,
	"space-around": Justify.SpaceAround,
	"space-evenly": Justify.SpaceEvenly,
});

const DIRECTION: Readonly<Record<string, FlexDirection>> = Object.freeze({
	row: FlexDirection.Row,
	column: FlexDirection.Column,
	"row-reverse": FlexDirection.RowReverse,
	"column-reverse": FlexDirection.ColumnReverse,
});

const POSITION_EDGES = Object.freeze([
	["top", Edge.Top],
	["left", Edge.Left],
	["right", Edge.Right],
	["bottom", Edge.Bottom],
] as const);

const PADDING_EDGES = Object.freeze([
	["padding", Edge.All],
	["paddingLeft", Edge.Left],
	["paddingRight", Edge.Right],
	["paddingTop", Edge.Top],
	["paddingBottom", Edge.Bottom],
] as const);

type Percent = `${number}%`;

function isPercent(value: unknown): value is Percent {
	return typeof value === "string" && value.endsWith("%");
}

/** A length Yoga accepts for min, max, padding and position: a number or a percentage. */
function length(value: unknown): number | Percent | undefined {
	return typeof value === "number" || isPercent(value) ? value : undefined;
}

/** A length that may also be `"auto"`: width and height. */
function dimension(value: unknown): number | Percent | "auto" | undefined {
	return value === "auto" ? "auto" : length(value);
}

function numberOf(value: unknown): number | undefined {
	return typeof value === "number" ? value : undefined;
}

function lookup<T>(table: Readonly<Record<string, T>>, key: unknown) {
	return typeof key === "string" && Object.hasOwn(table, key)
		? table[key]
		: undefined;
}

/** Whether a box lays its children out along the horizontal axis. */
function isRow(props: HostProps): boolean {
	return props.flexDirection === "row" || props.flexDirection === "row-reverse";
}

function applyStyle(node: YogaNode, props: HostProps): void {
	const width = dimension(props.width);
	if (width !== undefined) node.setWidth(width);
	const height = dimension(props.height);
	if (height !== undefined) node.setHeight(height);
	const minWidth = length(props.minWidth);
	if (minWidth !== undefined) node.setMinWidth(minWidth);
	const minHeight = length(props.minHeight);
	if (minHeight !== undefined) node.setMinHeight(minHeight);
	const maxWidth = length(props.maxWidth);
	if (maxWidth !== undefined) node.setMaxWidth(maxWidth);
	const maxHeight = length(props.maxHeight);
	if (maxHeight !== undefined) node.setMaxHeight(maxHeight);

	node.setFlexGrow(numberOf(props.flexGrow) ?? 0);
	const sized =
		typeof props.width === "number" || typeof props.height === "number";
	node.setFlexShrink(numberOf(props.flexShrink) ?? (sized ? 0 : 1));

	const direction = lookup(DIRECTION, props.flexDirection);
	if (direction !== undefined) node.setFlexDirection(direction);
	const alignItems = lookup(ALIGN, props.alignItems);
	if (alignItems !== undefined) node.setAlignItems(alignItems);
	const alignSelf = lookup(ALIGN, props.alignSelf);
	if (alignSelf !== undefined) node.setAlignSelf(alignSelf);
	const justify = lookup(JUSTIFY, props.justifyContent);
	if (justify !== undefined) node.setJustifyContent(justify);

	for (const [prop, edge] of PADDING_EDGES) {
		const padding = length(props[prop]);
		if (padding !== undefined) node.setPadding(edge, padding);
	}
	if (props.border) node.setBorder(Edge.All, 1);

	if (props.position === "absolute") {
		node.setPositionType(PositionType.Absolute);
	}
	for (const [prop, edge] of POSITION_EDGES) {
		const offset = length(props[prop]);
		if (offset !== undefined) node.setPosition(edge, offset);
	}
	if (props.overflow === "hidden") node.setOverflow(Overflow.Hidden);
}

/** Build the Yoga subtree for `element`. `parentIsRow` decides how a `<text>` is sized. */
function build(
	engine: Yoga,
	element: HostElement,
	parentIsRow: boolean,
): YogaNode {
	const node = engine.Node.create();
	try {
		applyStyle(node, element.props);
		if (element.kind === "text") {
			const natural = naturalSize(textOf(element));
			if (parentIsRow) node.setFlexBasis(natural.width);
			else node.setWidth(natural.width);
			node.setHeight(natural.height);
			return node;
		}
		const row = isRow(element.props);
		visibleElements(element).forEach((child, index) => {
			node.insertChild(build(engine, child, row), index);
		});
		return node;
	} catch (error) {
		// Children inserted so far belong to `node`, so this releases them too.
		node.freeRecursive();
		throw error;
	}
}

/** The frame a layout pass is computed for. */
export interface LayoutSize {
	readonly width: number;
	/** The frame's height, or with `fitContent` the most it may be. */
	readonly height: number;
	/** Take the height the content needs instead of `height`, never more than `height`. */
	readonly fitContent: boolean;
}

/**
 * Lay `root`'s children out and call `use` with the Yoga node of the frame and the number
 * of rows the frame has. The Yoga tree is freed before this returns or throws.
 *
 * The frame itself is a column box of the given width; its children are `root`'s children.
 * With `fitContent` the frame has no height of its own: the content is laid out at its
 * natural height and the frame is that many rows, or `height` rows when the content is
 * taller. Nothing is squeezed to fit; what does not fit is below the last row.
 */
export function withLayout<T>(
	engine: Yoga,
	root: HostElement,
	size: LayoutSize,
	use: (frame: HostElement, node: YogaNode, rows: number) => T,
): T {
	const frame: HostElement = {
		kind: "box",
		props: size.fitContent
			? { width: size.width }
			: { width: size.width, height: size.height },
		children: root.children,
		hidden: false,
	};
	const node = build(engine, frame, false);
	try {
		if (!size.fitContent) {
			node.calculateLayout(size.width, size.height);
			return use(frame, node, size.height);
		}
		node.calculateLayout(size.width, undefined);
		const natural = Math.max(0, Math.ceil(node.getComputedHeight()));
		return use(frame, node, Math.min(natural, size.height));
	} finally {
		node.freeRecursive();
	}
}
