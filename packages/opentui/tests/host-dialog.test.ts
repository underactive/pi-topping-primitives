// `showOpenTuiDialog` against a double of pi's `ui.custom`: the non-TUI fallback, what pi is
// asked for, how the overlay is sized, and every way the promise settles.
import assert from "node:assert/strict";
import { test } from "node:test";
import type {
	ExtensionCommandContext,
	ExtensionContext,
	Theme,
} from "@earendil-works/pi-coding-agent";
import {
	type Component,
	type Terminal,
	TuiAltScreen,
	type TuiMouseEvent,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { createElement as h, type ReactNode, useEffect } from "react";
import type { MouseEvent } from "../src/core/index.js";
import { showOpenTuiDialog } from "../src/host/dialog.js";
import { mountOpenTui, type OpenTuiErrorInfo } from "../src/host/mount.js";
import {
	useKeyboard,
	useRenderer,
	useTerminalDimensions,
} from "../src/react/hooks.js";
import { MOCKUP_PALETTE, theme } from "../src/theme/palette.js";
import {
	type ResolvedTheme,
	resolveTheme,
	type ThemeSource,
} from "../src/theme/resolve.js";
import {
	FAKE_COLORS,
	fakeHost,
	fakeTheme,
	fakeTui,
	flushPromises,
	stripStyles,
} from "./host-harness.js";

const OPTIONS = {
	title: "Settings",
	width: 30,
	maxHeight: 0.5,
	fallback: "fallback",
};

const line = (text: string) =>
	h("box", { height: 1 }, h("text", { fg: theme.text }, text));

/**
 * Never called: this is the compile-time half of the contract. The package declares its own
 * narrow parameter types so tests can pass doubles, and pi's real context and theme have to
 * keep fitting them without a cast.
 */
function acceptsPiTypes(
	ctx: ExtensionContext,
	commandCtx: ExtensionCommandContext,
	piTheme: Theme,
): [Promise<string>, Promise<string>, ResolvedTheme, ResolvedTheme] {
	return [
		showOpenTuiDialog<string>(ctx, () => null, OPTIONS),
		showOpenTuiDialog<string>(commandCtx, () => null, OPTIONS),
		resolveTheme(piTheme),
		MOCKUP_PALETTE,
	];
}

test("pi's own context and theme types are accepted as they are", () => {
	assert.equal(typeof acceptsPiTypes, "function");
});

/** A bordered dialog of `rows` lines that reports the size it was given and closes on keys. */
function Dialog({
	rows,
	done,
}: {
	rows: number;
	done: (result: string) => void;
}) {
	const { width, height } = useTerminalDimensions();
	const renderer = useRenderer();
	useKeyboard((key) => {
		if (key.name === "return") done("saved");
		if (key.name === "escape") renderer.destroy();
		if (key.name === "x") throw new Error("handler exploded");
	});
	const body: ReactNode[] = [line(`${width}x${height}`)];
	for (let index = 1; index < rows; index += 1) body.push(line(`row ${index}`));
	return h(
		"box",
		{
			border: true,
			borderColor: theme.borderFocus,
			backgroundColor: theme.panel,
		},
		...body,
	);
}

/** Open a dialog and wait until pi has the component. */
async function open(
	rows: number,
	terminalRows: number,
	overrides: Partial<typeof OPTIONS> & {
		onError?: (error: unknown, info: OpenTuiErrorInfo) => void;
	} = {},
	piTheme: ThemeSource = fakeTheme(),
) {
	const tui = fakeTui(terminalRows);
	const pi = fakeHost(tui.tui, piTheme);
	const result = showOpenTuiDialog<string>(
		pi.host,
		(done) => h(Dialog, { rows, done }),
		{ ...OPTIONS, ...overrides },
	);
	// Observed here so a rejection is never unhandled while the test is still working.
	const settled = result.then(
		(value) => ({ value }),
		(error: unknown) => ({ error }),
	);
	await flushPromises();
	return { tui, pi, settled };
}

test("outside TUI mode the fallback comes back and nothing is built", async () => {
	for (const mode of ["rpc", "json", "print"] as const) {
		const tui = fakeTui(40);
		const pi = fakeHost(tui.tui, fakeTheme(), mode);
		let built = 0;
		const result = await showOpenTuiDialog<string>(
			pi.host,
			() => {
				built += 1;
				return null;
			},
			OPTIONS,
		);
		assert.equal(result, "fallback", mode);
		assert.equal(built, 0, mode);
		assert.equal(pi.calls(), 0, mode);
	}
});

test("pi is asked for a blocked overlay of the dialog's width and height share", async () => {
	const { pi, settled } = await open(3, 40);
	assert.deepEqual(pi.shown()?.options, {
		overlay: true,
		blocked: { kind: "question", message: "Settings" },
		overlayOptions: { width: 30, maxHeight: "50%" },
	});
	pi.shown()?.component.handleInput?.("\r");
	assert.deepEqual(await settled, { value: "saved" });
});

test("maxHeight is a fraction of the terminal, clamped to what pi-tui can parse", async () => {
	const cases = [
		[0.85, "85%"],
		[1, "100%"],
		[5, "100%"],
		[0, "1%"],
		[-2, "1%"],
		[Number.NaN, "100%"],
		[0.333333, "33.33%"],
		[0.57, "57%"],
	] as const;
	for (const [maxHeight, expected] of cases) {
		const { pi, settled } = await open(1, 40, { maxHeight });
		const overlay = pi.shown()?.options?.overlayOptions;
		assert.deepEqual(
			overlay,
			{ width: 30, maxHeight: expected },
			String(maxHeight),
		);
		pi.shown()?.component.handleInput?.("\r");
		await settled;
	}
});

test("the dialog is as tall as its content and every line is exactly the overlay's width", async () => {
	const { pi, settled } = await open(3, 40);
	const lines = pi.shown()?.component.render(30) ?? [];

	// Three rows and a border: five lines, although the budget is twenty.
	assert.equal(lines.length, 5);
	for (const text of lines) assert.equal(visibleWidth(text), 30);
	// useTerminalDimensions reports the overlay: its width and the rows budget.
	assert.equal(stripStyles(lines[1] ?? ""), `│30x20${" ".repeat(23)}│`);
	assert.equal(stripStyles(lines[4] ?? ""), `└${"─".repeat(28)}┘`);

	pi.shown()?.component.handleInput?.("\r");
	await settled;
});

test("the dialog never returns more lines than its budget", async () => {
	// Forty rows of content, a terminal of twenty, half of it allowed.
	const { pi, settled } = await open(40, 20);
	const lines = pi.shown()?.component.render(30) ?? [];
	assert.equal(lines.length, 10);
	for (const text of lines) assert.equal(visibleWidth(text), 30);
	assert.equal(stripStyles(lines[1] ?? "").slice(1, 6), "30x10");

	pi.shown()?.component.handleInput?.("\r");
	await settled;
});

test("the budget matches pi-tui's own rounding for every terminal height", async () => {
	// pi-tui: floor(rows * percent / 100), at least 1 and at most the terminal. A line more
	// than that would be cropped by pi after the dialog had laid itself out.
	const piTuiMaxHeight = (rows: number, percent: number) =>
		Math.max(1, Math.min(Math.floor((rows * percent) / 100), rows));
	const { tui, pi, settled } = await open(200, 40, { maxHeight: 0.85 });
	for (let rows = 1; rows <= 120; rows += 1) {
		tui.rows = rows;
		const lines = pi.shown()?.component.render(30) ?? [];
		assert.equal(
			lines.length,
			piTuiMaxHeight(rows, 85),
			`terminal of ${rows} rows`,
		);
	}
	pi.shown()?.component.handleInput?.("\r");
	await settled;
});

test("a terminal that reports no height is treated as 24 rows", async () => {
	const { tui, pi, settled } = await open(40, 0, { maxHeight: 1 });
	assert.equal(pi.shown()?.component.render(30).length, 24);
	tui.rows = Number.NaN;
	assert.equal(pi.shown()?.component.render(30).length, 24);
	pi.shown()?.component.handleInput?.("\r");
	await settled;
});

test("pi narrowing the overlay narrows the dialog and what it is told", async () => {
	const { tui, pi, settled } = await open(3, 40);
	const component = pi.shown()?.component;

	// A terminal narrower than the dialog: pi renders the overlay at the terminal's width.
	const narrow = component?.render(18) ?? [];
	for (const text of narrow) assert.equal(visibleWidth(text), 18);
	assert.equal(stripStyles(narrow[1] ?? "").slice(1, 6), "18x20");

	// A terminal resize changes the budget on the next render.
	tui.rows = 10;
	const short = component?.render(18) ?? [];
	assert.equal(stripStyles(short[1] ?? "").slice(1, 5), "18x5");
	assert.equal(short.length, 5);

	component?.handleInput?.("\r");
	await settled;
});

test("a commit asks pi for a render", async () => {
	const { tui, pi, settled } = await open(2, 40);
	const before = tui.renders();
	assert.ok(before >= 1, "the first commit already asked");
	pi.shown()?.component.render(24);
	assert.ok(tui.renders() > before, "the resize committed and asked again");
	pi.shown()?.component.handleInput?.("\r");
	await settled;
});

test("done resolves with the result, and pi's dispose stops the dialog's effects", async () => {
	const log: string[] = [];
	const Timed = ({ done }: { done: (result: string) => void }) => {
		useKeyboard(() => done("finished"));
		useEffect(() => {
			const timer = setInterval(() => log.push("tick"), 1000);
			return () => {
				clearInterval(timer);
				log.push("stopped");
			};
		}, []);
		return line("timed");
	};
	const tui = fakeTui(40);
	const pi = fakeHost(tui.tui, fakeTheme());
	const result = showOpenTuiDialog<string>(
		pi.host,
		(done) => h(Timed, { done }),
		OPTIONS,
	);
	await flushPromises();

	pi.shown()?.component.handleInput?.("a");
	assert.equal(await result, "finished");
	assert.equal(pi.disposed(), 1);
	assert.equal(pi.shown(), undefined);
	assert.deepEqual(log, ["stopped"]);
});

test("a second done, or a key after closing, changes nothing", async () => {
	const { pi, settled } = await open(2, 40);
	const component = pi.shown()?.component;
	component?.handleInput?.("\r");
	component?.handleInput?.("\r");
	component?.handleInput?.("\x1b");
	assert.deepEqual(await settled, { value: "saved" });
	assert.equal(pi.disposed(), 1);
});

test("a component that destroys the renderer closes the dialog with the fallback", async () => {
	const { pi, settled } = await open(2, 40);
	pi.shown()?.component.handleInput?.("\x1b");
	assert.deepEqual(await settled, { value: "fallback" });
	assert.equal(pi.disposed(), 1);
});

test("a key handler that throws closes the dialog and rejects", async () => {
	const { pi, settled } = await open(2, 40);
	pi.shown()?.component.handleInput?.("x");
	const outcome = await settled;
	assert.match(
		String("error" in outcome ? outcome.error : ""),
		/handler exploded/,
	);
	assert.equal(pi.disposed(), 1);
});

test("a render error closes the dialog, rejects and reaches onError, with a quiet console", async () => {
	const seen: string[] = [];
	const consoleCalls: unknown[][] = [];
	const original = console.error;
	console.error = (...args: unknown[]) => {
		consoleCalls.push(args);
	};
	try {
		const Fragile = ({ done }: { done: (result: string) => void }) => {
			const { height } = useTerminalDimensions();
			useKeyboard((key) => {
				if (key.name === "return") done("never");
			});
			// Fine at first, broken once the terminal shrinks.
			if (height < 5) throw new Error("render exploded");
			return line("ok");
		};
		const tui = fakeTui(40);
		const pi = fakeHost(tui.tui, fakeTheme());
		const result = showOpenTuiDialog<string>(
			pi.host,
			(done) => h(Fragile, { done }),
			{
				...OPTIONS,
				onError: (error, info) =>
					seen.push(`${info.kind}: ${(error as Error).message}`),
			},
		);
		const settled = result.then(
			(value) => ({ value }),
			(error: unknown) => ({ error }),
		);
		await flushPromises();
		assert.equal(pi.shown()?.component.render(30).length, 1);

		tui.rows = 4;
		// The render that notices the new size is the one that fails. pi called render() and
		// must get lines back, not an exception: an empty overlay, which it is about to remove.
		const component = pi.shown()?.component;
		assert.deepEqual(component?.render(30), []);
		const outcome = await settled;
		assert.match(
			String("error" in outcome ? outcome.error : ""),
			/render exploded/,
		);
		assert.deepEqual(seen, ["uncaught: render exploded"]);
		assert.equal(pi.disposed(), 1);
	} finally {
		console.error = original;
	}
	assert.deepEqual(consoleCalls, []);
});

test("a dialog that fails or finishes during its first render is never shown and is torn down", async () => {
	const log: string[] = [];
	const Instant = ({ done }: { done: (result: string) => void }) => {
		useEffect(() => {
			done("instant");
			return () => {
				log.push("cleaned up");
			};
		}, [done]);
		return line("instant");
	};
	const tui = fakeTui(40);
	const pi = fakeHost(tui.tui, fakeTheme());
	const result = await showOpenTuiDialog<string>(
		pi.host,
		(done) => h(Instant, { done }),
		OPTIONS,
	);
	await flushPromises();
	assert.equal(result, "instant");
	assert.equal(pi.shown(), undefined);
	// pi never had the component, so it could not dispose it: the dialog did that itself.
	assert.equal(pi.disposed(), 0);
	assert.deepEqual(log, ["cleaned up"]);

	const Broken = (): ReactNode => {
		throw new Error("broken from the start");
	};
	const failing = showOpenTuiDialog<string>(
		fakeHost(tui.tui, fakeTheme()).host,
		() => h(Broken),
		OPTIONS,
	);
	await assert.rejects(failing, /broken from the start/);
});

test("a build function that throws rejects", async () => {
	const pi = fakeHost(fakeTui(40).tui, fakeTheme());
	await assert.rejects(
		showOpenTuiDialog<string>(
			pi.host,
			() => {
				throw new Error("cannot build");
			},
			OPTIONS,
		),
		/cannot build/,
	);
	assert.equal(pi.shown(), undefined);
});

test("dialog forwards mouse results and catches handler errors", async () => {
	for (const fails of [false, true]) {
		const tui = fakeTui(40);
		const pi = fakeHost(tui.tui, fakeTheme());
		const result = showOpenTuiDialog<string>(
			pi.host,
			(done) =>
				h("box", {
					width: 10,
					height: 2,
					onMouseDown: () => {
						if (fails) throw new Error("mouse exploded");
						done("clicked");
					},
				}),
			OPTIONS,
		);
		const settled = result.then(
			(value) => ({ value }),
			(error: unknown) => ({ error }),
		);
		await flushPromises();
		const component = pi.shown()?.component;
		component?.render(30);
		const event: TuiMouseEvent = {
			type: "press",
			button: "left",
			x: 1,
			y: 0,
			screenX: 6,
			screenY: 3,
			width: 30,
			height: 2,
			shift: false,
			alt: false,
			ctrl: false,
		};
		assert.deepEqual(
			component?.handleMouse?.(event),
			fails ? undefined : { handled: true },
		);
		const outcome = await settled;
		if (fails)
			assert.match(
				String("error" in outcome ? outcome.error : ""),
				/mouse exploded/,
			);
		else assert.deepEqual(outcome, { value: "clicked" });
		assert.equal(pi.disposed(), 1);
	}
});

/** Terminal driven by actual pi fullscreen mouse routing, without terminal I/O. */
class MouseTerminal implements Terminal {
	columns = 40;
	rows = 10;
	kittyProtocolActive = false;
	onInput: (data: string) => void = () => {};
	start(onInput: (data: string) => void) {
		this.onInput = onInput;
	}
	stop() {}
	async drainInput() {}
	write() {}
	moveBy() {}
	hideCursor() {}
	showCursor() {}
	clearLine() {}
	clearFromCursor() {}
	clearScreen() {}
	setTitle() {}
	setProgress() {}
	setProgramStatus() {}
}

test("stacked OpenTUI mounts suppress the lower host until the upper closes", () => {
	for (const [lowerName, upperName] of [
		["observe", "cancel"],
		["cancel", "observe"],
	] as const) {
		const terminal = new MouseTerminal();
		const tui = new TuiAltScreen(terminal, false, undefined, {
			mouse: true,
			copyOnSelect: false,
		});
		const seen: string[] = [];
		const suppressed: string[] = [];
		const editor: Component = {
			render: (width) => "editor".padEnd(width).split("\n"),
			invalidate() {},
			handleMouse(event) {
				if (event.type === "click") {
					seen.push("editor:click");
					return { handled: true, focus: true };
				}
			},
		};
		tui.addChild(editor);
		tui.setFocus(editor);
		tui.start();
		const activity = [lowerName, upperName];
		const makeHost = (
			name: string,
			width: number,
		): { component: Component; close(): void } => {
			const onEvent = (event: MouseEvent) => seen.push(`${name}:${event.type}`);
			const mounted = mountOpenTui(
				h("box", {
					width,
					height: 1,
					onMouseDown: onEvent,
					onMouseScroll: onEvent,
				}),
				{ width, height: 1, theme: MOCKUP_PALETTE },
			);
			return {
				component: {
					render: () => mounted.lines(),
					invalidate() {},
					handleMouse(event) {
						if (activity.at(-1) !== name) {
							suppressed.push(`${name}:${event.type}`);
							return event.type === "press" || event.type === "wheel"
								? { handled: true }
								: undefined;
						}
						return mounted.handleMouse(event);
					},
				},
				close: () => mounted.unmount(),
			};
		};
		const lower = makeHost(lowerName, 20);
		const upper = makeHost(upperName, 8);
		const lowerHandle = tui.showOverlay(lower.component, {
			row: 2,
			col: 2,
			width: 20,
		});
		const upperHandle = tui.showOverlay(upper.component, {
			row: 2,
			col: 12,
			width: 8,
		});
		const send = (x: number, y: number, button: number, suffix = "M") => {
			terminal.onInput(`\u001b[<${button};${x + 1};${y + 1}${suffix}`);
			tui.renderNow();
		};
		const click = (x: number, y: number) => {
			send(x, y, 0);
			send(x, y, 0, "m");
		};
		try {
			tui.renderNow();
			click(4, 2);
			send(4, 2, 65);
			assert.ok(suppressed.includes(`${lowerName}:press`));
			assert.ok(suppressed.includes(`${lowerName}:wheel`));
			assert.ok(!seen.some((entry) => entry.startsWith(`${lowerName}:`)));
			click(14, 2);
			assert.ok(seen.includes(`${upperName}:down`));
			click(1, 0);
			assert.ok(seen.includes("editor:click"));
			assert.equal(upperHandle.isFocused(), false);
			const before = seen.filter(
				(entry) => entry === `${upperName}:down`,
			).length;
			click(15, 2);
			assert.equal(
				seen.filter((entry) => entry === `${upperName}:down`).length,
				before + 1,
			);
			activity.pop();
			upperHandle.hide();
			upper.close();
			tui.renderNow();
			click(4, 2);
			send(4, 2, 65);
			assert.ok(seen.includes(`${lowerName}:down`));
			assert.ok(seen.includes(`${lowerName}:scroll`));
		} finally {
			upperHandle.hide();
			lowerHandle.hide();
			upper.close();
			lower.close();
			tui.stop();
		}
	}
});

test("the dialog is drawn in the pi theme, and invalidate picks up a theme change", async () => {
	const colors: Record<string, string> = { ...FAKE_COLORS };
	const piTheme = fakeTheme(colors);
	// pi's `theme` is a proxy over the current theme: the same object, new colours.
	const live: ThemeSource = {
		get colors() {
			return fakeTheme(colors).colors;
		},
		getColorMode: piTheme.getColorMode,
	};
	const { pi, settled } = await open(2, 40, {}, live);
	const component = pi.shown()?.component;

	// borderFocus is mdHeading, #a0000d, over a panel of toolPendingBg (#303030) darkened by 20%.
	const firstLine = component?.render(30)[0] ?? "";
	assert.ok(
		firstLine.includes("\x1b[38;2;160;0;13m"),
		JSON.stringify(firstLine),
	);
	assert.ok(
		firstLine.includes("\x1b[48;2;38;38;38m"),
		JSON.stringify(firstLine),
	);

	colors.mdHeading = "#00ff00";
	assert.ok(
		(component?.render(30)[0] ?? "").includes("38;2;160;0;13"),
		"still the old frame",
	);
	component?.invalidate();
	assert.ok((component?.render(30)[0] ?? "").includes("\x1b[38;2;0;255;0m"));

	component?.handleInput?.("\r");
	await settled;
});
