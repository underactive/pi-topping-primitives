/**
 * The host tree React reconciles into: `<box>` and `<text>` elements and the strings inside
 * them. Layout and paint read this tree; only the reconciler writes it.
 *
 * Contract:
 * - Plain objects, no classes, no module state. Props are kept exactly as React passed them
 *   and validated where they are read, so an odd value is ignored there instead of throwing
 *   during a commit.
 * - `hidden` is React's own visibility (a suspended subtree), not a prop.
 */

/** Props as React hands them over: untyped until a reader checks them. */
export type HostProps = Readonly<Record<string, unknown>>;

/** A string child. Only meaningful directly inside a `<text>`. */
export interface HostText {
	readonly kind: "#text";
	text: string;
	hidden: boolean;
}

/** A `<box>` or `<text>` element. */
export interface HostElement {
	readonly kind: "box" | "text";
	props: HostProps;
	children: HostNode[];
	hidden: boolean;
}

export type HostNode = HostElement | HostText;

/** What one mount hands the reconciler as its root. */
export interface HostContainer {
	/** Holds the mounted tree's top-level nodes; never painted itself. */
	readonly root: HostElement;
	/** Called after every commit, once the tree is consistent again. */
	onCommit(): void;
}

export function createElementNode(
	kind: "box" | "text",
	props: HostProps,
): HostElement {
	return { kind, props, children: [], hidden: false };
}

export function createTextNode(text: string): HostText {
	return { kind: "#text", text, hidden: false };
}

export function removeChild(parent: HostElement, child: HostNode): void {
	const index = parent.children.indexOf(child);
	if (index >= 0) parent.children.splice(index, 1);
}

/** Append `child`, moving it when it is already a child, which is how React reorders. */
export function appendChild(parent: HostElement, child: HostNode): void {
	removeChild(parent, child);
	parent.children.push(child);
}

/** Insert `child` before `before`, moving it when it is already a child. */
export function insertBefore(
	parent: HostElement,
	child: HostNode,
	before: HostNode,
): void {
	removeChild(parent, child);
	const index = parent.children.indexOf(before);
	if (index < 0) parent.children.push(child);
	else parent.children.splice(index, 0, child);
}

/** The element children that take part in layout and paint, in document order. */
export function visibleElements(node: HostElement): HostElement[] {
	return node.children.filter(
		(child): child is HostElement => child.kind !== "#text" && !child.hidden,
	);
}
