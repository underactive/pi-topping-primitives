/**
 * Mounts a React tree of `<box>` and `<text>` and exposes it as frames: ANSI lines for a
 * pi-tui component, or cells for a parity check.
 *
 * Contract:
 * - The first render is synchronous: when `mountOpenTui` returns, the tree is committed, its
 *   effects have run and its `useKeyboard` handlers are subscribed, so the first frame is
 *   complete and a key typed ahead is not lost. A resize renders synchronously too.
 * - A key is committed before `input()` returns: its handlers run at React's discrete
 *   (keypress) priority and the update, with its effects, is flushed at once. pi-tui hands a
 *   burst of keys (a paste, fast typing, a slow link) to `input()` back to back in one task;
 *   each key's handlers then see the state the key before it left, so a filter built as
 *   `filter + typed` keeps every character. OpenTUI itself drops all but the last there.
 *   Called while React is rendering, the update is flushed when that render finishes.
 * - Every other update (a timer, a promise, an effect) is scheduled by React as usual and
 *   lands a moment later. `onCommit` fires after every commit, the first one included, so
 *   it can run before `mountOpenTui` has returned: it must not use the returned object.
 * - A frame is computed once per commit, resize or theme change and reused until the next.
 *   `cells()` and `lines()` hand out copies, so a caller cannot disturb the cache.
 * - `unmount()` is synchronous and final: effect cleanups have run and every keyboard
 *   handler is gone when it returns, so a component's timers do not outlive its dialog.
 *   Called while React is rendering (from inside an effect), it completes as soon as that
 *   render does. Layout keeps nothing between frames, so there is no Yoga tree to release.
 * - Errors never reach the console. `onError` receives everything React reports: an
 *   `uncaught` error (React has unmounted the tree by then), an error a component's error
 *   boundary `caught`, and one React recovered from by rendering again (`recoverable`).
 *   Without `onError` an uncaught error is thrown from the next frame read, so a broken
 *   component cannot pass for a blank frame. A throwing `onError` is ignored: React would
 *   rethrow it out of band, and under pi nothing could catch it.
 * - A key or mouse handler that throws does so in the caller's stack after prior updates flush.
 * - Mouse events use the last published frame's hit geometry and live handlers. An invalidated
 *   cache does not replace that geometry until another frame is read.
 */
import type {
	TuiMouseEvent,
	TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { createElement, type ReactNode } from "react";
import { ConcurrentRoot } from "react-reconciler/constants.js";
import type { CliRenderer } from "../core/index.js";
import { type HostBridge, HostContext } from "../react/context.js";
import { type KeyEvent, toKeyEvent } from "../react/keys.js";
import type { ResolvedTheme } from "../theme/resolve.js";
import { type AnsiWriter, createAnsiWriter } from "./ansi.js";
import { withLayout, yoga } from "./layout.js";
import { dispatchMouse } from "./mouse.js";
import { type Cell, type PaintedFrame, paintFrame } from "./paint.js";
import { reconciler } from "./reconciler.js";
import { createElementNode, type HostContainer } from "./tree.js";

/** Where React reported an error from. */
export interface OpenTuiErrorInfo {
	/**
	 * `uncaught`: no error boundary took it and the tree is gone. `caught`: a boundary in the
	 * tree handled it. `recoverable`: React rendered again and succeeded.
	 */
	readonly kind: "uncaught" | "caught" | "recoverable";
	/** React's component stack, when it has one. */
	readonly componentStack?: string;
}

export interface MountOptions {
	/** Columns of the frame. */
	width: number;
	/** Rows of the frame, and what `useTerminalDimensions()` reports as the height. */
	height: number;
	/** What the palette's sentinels resolve to; `MOCKUP_PALETTE` or a `resolveTheme()` result. */
	theme: ResolvedTheme;
	/** Called after every React commit: the next frame read will differ. Must not throw. */
	onCommit?: () => void;
	/** Called once, when a component calls `useRenderer().destroy()`. */
	onExit?: () => void;
	/** Receives every error React reports. See the module contract for the default. */
	onError?: (error: unknown, info: OpenTuiErrorInfo) => void;
	/**
	 * Make the frame as tall as its content needs instead of `height` rows, and never taller
	 * than `height`. Used by `showOpenTuiDialog`, whose overlay is sized to the dialog.
	 */
	fitContent?: boolean;
}

export interface Mounted {
	/** The frame as ANSI lines, each exactly `width` columns, for `Component.render()`. */
	lines(): string[];
	/** The frame as cells, `[row][column]`, colours resolved through the theme. */
	cells(): Cell[][];
	/** The frame's characters, rows joined with a line break. */
	charFrame(): string;
	/** Deliver one key sequence, already split the way pi-tui delivers input. */
	input(data: string): void;
	/** Deliver a structured pi mouse event against the last published frame. */
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined;
	/** Change the frame size. The tree re-renders with the new `useTerminalDimensions()`. */
	resize(width: number, height: number): void;
	/** Paint with another theme from the next frame on, for a pi theme change. */
	setTheme(theme: ResolvedTheme): void;
	/** Tear the tree down. Safe to call more than once. */
	unmount(): void;
}

interface Size {
	readonly width: number;
	readonly height: number;
}

/** Whole, non-negative cell counts. Anything else would not survive `Array.from`. */
function normalizeSize(width: number, height: number): Size {
	const whole = (value: number) =>
		Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
	return { width: whole(width), height: whole(height) };
}

export function mountOpenTui(
	element: ReactNode,
	options: MountOptions,
): Mounted {
	const handlers = new Set<(key: KeyEvent) => void>();
	let size = normalizeSize(options.width, options.height);
	let theme = options.theme;
	let writer: AnsiWriter = createAnsiWriter(theme.colorMode ?? "truecolor");
	let frame: PaintedFrame | undefined;
	let displayed: PaintedFrame | undefined;
	let ansi: string[] | undefined;
	let failure: { readonly error: unknown } | undefined;
	let exited = false;
	let unmounted = false;

	let resolveClosed: () => void = () => {};
	const closed = new Promise<void>((resolve) => {
		resolveClosed = resolve;
	});
	const renderer: CliRenderer = {
		destroy() {
			if (exited) return;
			exited = true;
			resolveClosed();
			options.onExit?.();
		},
		closed,
	};
	const subscribe = (handler: (key: KeyEvent) => void) => {
		handlers.add(handler);
		return () => {
			handlers.delete(handler);
		};
	};

	const invalidate = () => {
		frame = undefined;
		ansi = undefined;
	};
	const container: HostContainer = {
		root: createElementNode("box", {}),
		onCommit() {
			invalidate();
			options.onCommit?.();
		},
	};

	const report =
		(kind: OpenTuiErrorInfo["kind"]) =>
		(error: unknown, info: { componentStack?: string }) => {
			if (kind === "uncaught") failure ??= { error };
			if (options.onError === undefined) return;
			try {
				options.onError(error, {
					kind,
					...(typeof info.componentStack === "string"
						? { componentStack: info.componentStack }
						: {}),
				});
			} catch {
				// See the module contract: there is nowhere left to report this to.
			}
		};

	const root = reconciler.createContainer(
		container,
		ConcurrentRoot,
		null,
		false,
		null,
		"",
		report("uncaught"),
		report("caught"),
		report("recoverable"),
		() => {},
		null,
	);

	const render = () => {
		const bridge: HostBridge = {
			subscribe,
			renderer,
			width: size.width,
			height: size.height,
		};
		const tree = createElement(
			HostContext.Provider,
			{ value: bridge },
			element,
		);
		if (reconciler.isAlreadyRendering()) {
			// Mounted or resized from inside another render: React finishes that one first.
			reconciler.updateContainer(tree, root, null, null);
			return;
		}
		reconciler.updateContainerSync(tree, root, null, null);
		reconciler.flushSyncWork();
		reconciler.flushPassiveEffects();
	};

	const paint = (): Cell[][] => {
		if (failure !== undefined && options.onError === undefined) {
			throw failure.error;
		}
		frame ??= withLayout(
			yoga,
			container.root,
			{ ...size, fitContent: options.fitContent === true },
			(box, node, rows) => paintFrame(box, node, size.width, rows, theme),
		);
		displayed = frame;
		return frame.cells;
	};

	render();

	return {
		lines() {
			const cells = paint();
			ansi ??= cells.map((row) => writer.line(row));
			return [...ansi];
		},
		cells: () => paint().map((row) => row.map((cell) => ({ ...cell }))),
		charFrame: () =>
			paint()
				.map((row) => row.map((cell) => cell.ch).join(""))
				.join("\n"),
		input(data) {
			if (unmounted) return;
			const event = toKeyEvent(data);
			try {
				reconciler.discreteUpdates(
					() => {
						// A handler may close the dialog, which unmounts the tree: the handlers
						// after it belong to components that are gone and must not run.
						for (const handler of [...handlers]) {
							if (handlers.has(handler)) handler(event);
						}
					},
					undefined,
					undefined,
					undefined,
					undefined,
				);
			} finally {
				// Also after a handler threw: what the handlers before it set is committed.
				if (!unmounted && !reconciler.isAlreadyRendering()) {
					reconciler.flushSyncWork();
					reconciler.flushPassiveEffects();
				}
			}
		},
		handleMouse(event) {
			if (unmounted) return undefined;
			try {
				return reconciler.discreteUpdates(
					() =>
						dispatchMouse(event, displayed, container.root, () => !unmounted),
					undefined,
					undefined,
					undefined,
					undefined,
				);
			} finally {
				if (!unmounted && !reconciler.isAlreadyRendering()) {
					reconciler.flushSyncWork();
					reconciler.flushPassiveEffects();
				}
			}
		},
		resize(width, height) {
			const next = normalizeSize(width, height);
			if (next.width === size.width && next.height === size.height) return;
			size = next;
			invalidate();
			if (!unmounted) render();
		},
		setTheme(next) {
			theme = next;
			writer = createAnsiWriter(next.colorMode ?? "truecolor");
			invalidate();
		},
		unmount() {
			if (unmounted) return;
			unmounted = true;
			reconciler.updateContainerSync(null, root, null, null);
			// Inside a render React cannot be flushed again; it runs this update, and the
			// effect cleanups with it, as soon as the render it is in has finished.
			if (!reconciler.isAlreadyRendering()) {
				reconciler.flushSyncWork();
				reconciler.flushPassiveEffects();
			}
			handlers.clear();
			invalidate();
			displayed = undefined;
			resolveClosed();
		},
	};
}
