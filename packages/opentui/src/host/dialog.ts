/**
 * Shows a React dialog as a pi overlay: `showMenu`'s wrapping of `ctx.ui.custom`, with the
 * component rendered by `mountOpenTui`.
 *
 * Contract:
 * - Requires TUI mode. In any other mode the promise resolves with `fallback` at once and
 *   `build` is never called.
 * - The overlay is `width` columns wide (pi narrows it on a narrower terminal) and at most
 *   `maxHeight` of the terminal's rows tall. `maxHeight` is a fraction, 0.85 for 85%; values
 *   outside 0.01 to 1 are clamped. The dialog is as tall as its content, up to that budget,
 *   and every line is exactly as wide as pi asked for. The budget is computed with pi-tui's
 *   own arithmetic, so pi never crops a line this component returned. Content taller than
 *   the budget keeps its natural layout and loses its bottom rows, which is also what pi
 *   does to an overlay that is too tall; nothing is squeezed to fit.
 * - The overlay options are handed to pi once, as a width and a percentage, because pi
 *   resolves an options function only when the overlay is shown; a percentage is what it
 *   re-evaluates on every terminal resize.
 * - `useTerminalDimensions()` reports the overlay, not the terminal: `{ width: overlay
 *   width, height: rows budget }`. A dialog that windows its rows by that height fits.
 * - While open, pi reports itself blocked on a question, with `title` as the message.
 * - The promise settles once. `done(result)` resolves with the result. A component calling
 *   `useRenderer().destroy()` resolves with `fallback`. An error React could not hand to an
 *   error boundary, or a key or mouse handler that throws, rejects with that error after the overlay
 *   has closed. Nothing is written to the console. `onError` additionally sees every error
 *   React reports, including the ones a boundary caught or React recovered from.
 * - pi disposes the component when the overlay closes; disposal unmounts the tree, which
 *   runs effect cleanups, so a component's timers stop with its dialog.
 * - A pi theme change re-resolves the palette on the next frame.
 */
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Component, TUI } from "@earendil-works/pi-tui";
import type { ReactNode } from "react";
import { resolveTheme, type ThemeSource } from "../theme/resolve.js";
import { mountOpenTui, type OpenTuiErrorInfo } from "./mount.js";

/** The two members of pi's extension context a dialog needs. `ExtensionContext` satisfies it. */
export interface DialogHost {
	readonly mode: ExtensionContext["mode"];
	readonly ui: Pick<ExtensionContext["ui"], "custom">;
}

export interface OpenTuiDialogOptions<T> {
	/** Reported to pi as the question the session is blocked on. Not drawn. */
	title: string;
	/** Overlay width in columns. */
	width: number;
	/** The most of the terminal's height the dialog may take, as a fraction: 0.85 is 85%. */
	maxHeight: number;
	/** The result outside TUI mode, and when a component closes the dialog without one. */
	fallback: T;
	/** Sees every error React reports. An uncaught one also rejects the promise. */
	onError?: (error: unknown, info: OpenTuiErrorInfo) => void;
}

type Outcome<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: unknown };

/** Rows assumed when the terminal does not report its height. */
const FALLBACK_TERMINAL_ROWS = 24;

/** `maxHeight` as a percentage with at most two decimals, the form pi-tui's size parser reads. */
function heightPercent(maxHeight: number): number {
	const fraction = Number.isFinite(maxHeight)
		? Math.min(1, Math.max(0.01, maxHeight))
		: 1;
	return Math.round(fraction * 10000) / 100;
}

/** The rows pi-tui will allow an overlay with `maxHeight: "<percent>%"` on this terminal. */
function rowsBudget(tui: TUI, percent: number): number {
	const reported = tui.terminal.rows;
	const rows =
		Number.isFinite(reported) && reported > 0
			? Math.floor(reported)
			: FALLBACK_TERMINAL_ROWS;
	return Math.max(1, Math.min(rows, Math.floor((rows * percent) / 100)));
}

function createDialogComponent<T>(
	tui: TUI,
	piTheme: ThemeSource,
	build: (done: (result: T) => void) => ReactNode,
	options: OpenTuiDialogOptions<T>,
	percent: number,
	finish: (outcome: Outcome<T>) => void,
): Component & { dispose(): void } {
	let settled = false;
	const settle = (outcome: Outcome<T>) => {
		if (settled) return;
		settled = true;
		finish(outcome);
	};

	const mounted = mountOpenTui(
		build((result) => settle({ ok: true, value: result })),
		{
			width: options.width,
			height: rowsBudget(tui, percent),
			theme: resolveTheme(piTheme),
			fitContent: true,
			onCommit: () => tui.requestRender(),
			onExit: () => settle({ ok: true, value: options.fallback }),
			onError(error, info) {
				if (info.kind === "uncaught") settle({ ok: false, error });
				options.onError?.(error, info);
			},
		},
	);
	// The first render is synchronous, so the dialog can already be over: a component that
	// failed, or one that finished in its first effect. pi drops a component whose dialog
	// closed before it was shown without disposing it, so the tree is taken down here.
	if (settled) mounted.unmount();

	return {
		render(width) {
			mounted.resize(width, rowsBudget(tui, percent));
			return mounted.lines();
		},
		handleInput(data) {
			try {
				mounted.input(data);
			} catch (error) {
				settle({ ok: false, error });
			}
		},
		handleMouse(event) {
			try {
				return mounted.handleMouse(event);
			} catch (error) {
				settle({ ok: false, error });
				return undefined;
			}
		},
		invalidate() {
			mounted.setTheme(resolveTheme(piTheme));
		},
		dispose() {
			mounted.unmount();
		},
	};
}

/**
 * Show `build(done)` as a modal overlay and resolve with what the dialog passes to `done`.
 * See the module contract for sizing, errors and the non-TUI fallback.
 */
export async function showOpenTuiDialog<T>(
	ctx: DialogHost,
	build: (done: (result: T) => void) => ReactNode,
	options: OpenTuiDialogOptions<T>,
): Promise<T> {
	if (ctx.mode !== "tui") return options.fallback;

	const percent = heightPercent(options.maxHeight);
	const outcome = await ctx.ui.custom<Outcome<T>>(
		(tui, theme, _keybindings, done) =>
			createDialogComponent(tui, theme, build, options, percent, done),
		{
			overlay: true,
			blocked: { kind: "question", message: options.title },
			overlayOptions: { width: options.width, maxHeight: `${percent}%` },
		},
	);
	if (!outcome.ok) throw outcome.error;
	return outcome.value;
}
