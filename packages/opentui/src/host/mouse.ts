/**
 * Deliver pi mouse events against the geometry of the last published frame.
 * Geometry is a snapshot, but handlers are read from the live reconciled tree.
 */
import type {
	TuiMouseEvent,
	TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import type { MouseEvent } from "../core/index.js";
import type { HitNode, PaintedFrame } from "./paint.js";
import type { HostElement } from "./tree.js";

/** Hit-test in reverse paint order, then bubble along the still-mounted path. */
export function dispatchMouse(
	event: TuiMouseEvent,
	frame: PaintedFrame | undefined,
	root: HostElement,
	alive: () => boolean,
): TuiMouseEventResult | undefined {
	if (frame === undefined || !alive()) return undefined;
	if (
		event.x < 0 ||
		event.y < 0 ||
		event.x >= frame.width ||
		event.y >= frame.height
	)
		return undefined;
	const isPress = event.type === "press" && event.button === "left";
	const isWheel = event.type === "wheel";
	if (!isPress && !isWheel) return undefined;

	const delta = event.wheelDelta;
	if (
		isWheel &&
		(delta === undefined || !Number.isFinite(delta) || delta === 0)
	) {
		return { handled: true };
	}

	const contains = (rect: HitNode["rect"]) =>
		event.x >= rect.x &&
		event.y >= rect.y &&
		event.x < rect.x + rect.w &&
		event.y < rect.y + rect.h;
	const target = frame.hits.findLast(
		(hit) => contains(hit.rect) && contains(hit.clip),
	);
	const path: HitNode[] = [];
	// The outermost frame is synthetic and has no handler of its own.
	for (let node = target; node?.parent !== undefined; node = node.parent) {
		path.push(node);
	}
	path.reverse();

	// A commit may have removed or hidden a formerly painted child. Never call its
	// stale handler, but keep its still-live ancestors on the painted hit path.
	let parent = root;
	let live = 0;
	for (const hit of path) {
		if (hit.element.hidden || !parent.children.includes(hit.element)) break;
		parent = hit.element;
		live += 1;
	}

	let stopped = false;
	let currentTarget: MouseEvent["currentTarget"] = null;
	const mouseEvent: MouseEvent = {
		type: isPress ? "down" : "scroll",
		button: isPress || (delta ?? 0) < 0 ? 0 : 1,
		x: event.screenX,
		y: event.screenY,
		get currentTarget() {
			return currentTarget;
		},
		modifiers: { shift: event.shift, alt: event.alt, ctrl: event.ctrl },
		...(isWheel
			? {
					scroll: {
						direction: (delta ?? 0) < 0 ? ("up" as const) : ("down" as const),
						delta: 1,
					},
				}
			: {}),
		stopPropagation() {
			stopped = true;
		},
	};
	let handled = false;
	for (let index = live - 1; index >= 0 && !stopped && alive(); index -= 1) {
		const hit = path[index];
		if (hit === undefined) continue;
		const handler =
			hit.element.props[isPress ? "onMouseDown" : "onMouseScroll"];
		if (typeof handler !== "function") continue;
		currentTarget = {
			x: event.screenX - event.x + hit.rect.x,
			y: event.screenY - event.y + hit.rect.y,
		};
		handled = true;
		handler(mouseEvent);
	}
	return isWheel || handled ? { handled: true } : undefined;
}
