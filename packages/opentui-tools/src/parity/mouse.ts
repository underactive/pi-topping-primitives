/** pi-compatible routing of SGR case bytes to the full-frame mounted component. */
import type {
	TuiMouseButton,
	TuiMouseEvent,
	TuiMouseEventResult,
} from "@earendil-works/pi-tui";

interface MouseTarget {
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined;
}

interface Gesture {
	readonly x: number;
	readonly y: number;
	readonly handled: boolean;
	moved: boolean;
}

/** Route a sequence, returning false when it is not an SGR mouse event. */
export function createMouseRouter(
	target: MouseTarget,
	width: number,
	height: number,
): (sequence: string) => boolean {
	let gesture: Gesture | undefined;
	let lastClick:
		| { x: number; y: number; time: number; count: number }
		| undefined;
	return (sequence) => {
		// biome-ignore lint/suspicious/noControlCharactersInRegex: SGR begins with ESC
		const match = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])$/.exec(sequence);
		if (match === null) return false;
		const bits = Number(match[1]);
		const x = Number(match[2]) - 1;
		const y = Number(match[3]) - 1;
		const code = bits & 3;
		const wheel = (bits & 64) !== 0 && (code === 0 || code === 1);
		const release = match[4] === "m";
		const motion = (bits & 32) !== 0;
		const buttons: readonly TuiMouseButton[] = [
			"left",
			"middle",
			"right",
			"none",
		];
		const button = buttons[code] ?? "none";
		const type = wheel
			? "wheel"
			: release
				? "release"
				: motion
					? button === "none"
						? "move"
						: "drag"
					: "press";
		const event: TuiMouseEvent = {
			type,
			button: wheel ? "none" : button,
			x,
			y,
			screenX: x,
			screenY: y,
			width,
			height,
			shift: (bits & 4) !== 0,
			alt: (bits & 8) !== 0,
			ctrl: (bits & 16) !== 0,
			...(wheel ? { wheelDelta: code === 0 ? -1 : 1 } : {}),
		};
		const inside = x >= 0 && y >= 0 && x < width && y < height;
		if (wheel) {
			if (inside) target.handleMouse(event);
			return true;
		}
		if (gesture?.handled === true) {
			if (gesture.x !== x || gesture.y !== y) {
				gesture.moved = true;
				lastClick = undefined;
			}
			target.handleMouse(event);
			if (release) {
				if (!gesture.moved && gesture.x === x && gesture.y === y) {
					const now = Date.now();
					const previous = lastClick;
					const count =
						previous &&
						now - previous.time <= 500 &&
						previous.x === x &&
						previous.y === y
							? (previous.count % 3) + 1
							: 1;
					lastClick = { x, y, time: now, count };
					target.handleMouse({ ...event, type: "click", clickCount: count });
				}
				gesture = undefined;
			}
			return true;
		}
		const result = inside ? target.handleMouse(event) : undefined;
		if (type === "press") {
			const handled =
				result?.handled === true ||
				result?.capture === true ||
				result?.focus === true;
			gesture =
				handled || (inside && button === "left")
					? { x, y, handled, moved: false }
					: undefined;
		} else if (gesture !== undefined) {
			if (motion || gesture.x !== x || gesture.y !== y) gesture.moved = true;
			if (release) {
				if (!gesture.moved && inside && gesture.x === x && gesture.y === y) {
					target.handleMouse({ ...event, type: "click", clickCount: 1 });
				}
				gesture = undefined;
			}
		}
		return true;
	};
}
