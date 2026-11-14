// Shared by the host tests: a JSON tree notation, a mount that counts commits, a settle that
// waits on those commits instead of the clock, and doubles for pi's theme, TUI and `ui.custom`.
import type {
	KeybindingsManager,
	Theme,
} from "@earendil-works/pi-coding-agent";
import {
	type Color,
	type Component,
	type OverlayOptions,
	parseColor,
	type TerminalColorMode,
	type TUI,
} from "@earendil-works/pi-tui";
import { createElement, type ReactNode } from "react";
import type { DialogHost } from "../src/host/dialog.js";
import {
	type Mounted,
	type MountOptions,
	mountOpenTui,
} from "../src/host/mount.js";
import type { Cell } from "../src/host/paint.js";
import { MOCKUP_PALETTE } from "../src/theme/palette.js";
import type { ThemeSource } from "../src/theme/resolve.js";

/** `["box", props, ...children]`, with strings as text. The notation the golden fixture uses. */
export type TreeSpec =
	| string
	| readonly [string, Record<string, unknown>, ...TreeSpec[]];

export function tree(spec: TreeSpec): ReactNode {
	if (typeof spec === "string") return spec;
	const [type, props, ...children] = spec;
	return createElement(type, props, ...children.map(tree));
}

/** One finished cell as `<fg>/<bg>/<attributes>`, `-` for no colour: the fixture's notation. */
export function styleOf(cell: Cell): string {
	return `${cell.fg ?? "-"}/${cell.bg ?? "-"}/${cell.attrs & 255}`;
}

/** A row of cell styles as runs, `3x#ffffff/-/0 2x#9ece6a/#24283b/1`. */
export function styleRuns(row: readonly Cell[]): string {
	const runs: { style: string; count: number }[] = [];
	for (const cell of row) {
		const style = styleOf(cell);
		const last = runs.at(-1);
		if (last !== undefined && last.style === style) last.count += 1;
		else runs.push({ style, count: 1 });
	}
	return runs.map((run) => `${run.count}x${run.style}`).join(" ");
}

export interface Harness {
	readonly mounted: Mounted;
	/** Commits so far, the first one included. */
	commits(): number;
	/** Wait until React has nothing left to do. */
	settle(): Promise<void>;
	/** Deliver one key, then settle. */
	press(data: string): Promise<void>;
	/** The frame's rows as plain text. */
	rows(): string[];
}

/**
 * Wait until `commits` has stopped changing for two turns of the event loop. React schedules
 * its work with `setImmediate`, so a turn is the unit that matters and no test sleeps.
 */
export async function settleCommits(commits: () => number): Promise<void> {
	let seen = commits();
	let quiet = 0;
	while (quiet < 2) {
		await new Promise<void>((resolve) => setImmediate(resolve));
		const now = commits();
		if (now === seen) quiet += 1;
		else {
			seen = now;
			quiet = 0;
		}
	}
}

/** Mount with the mockup palette unless `options.theme` says otherwise. */
export function mount(
	node: ReactNode,
	options: Partial<MountOptions> & { width: number; height: number },
): Harness {
	let commits = 0;
	const mounted = mountOpenTui(node, {
		theme: MOCKUP_PALETTE,
		...options,
		onCommit() {
			commits += 1;
			options.onCommit?.();
		},
	});
	const settle = () => settleCommits(() => commits);
	return {
		mounted,
		commits: () => commits,
		settle,
		async press(data) {
			mounted.input(data);
			await settle();
		},
		rows: () => mounted.charFrame().split("\n"),
	};
}

/** Token colours for a pretend pi theme; every value is distinct so a mix-up shows. */
export const FAKE_COLORS = Object.freeze({
	accent: "#a00001",
	border: "#a00002",
	borderAccent: "#a00003",
	text: "#a00004",
	muted: "#a00005",
	dim: "#a00006",
	success: "#a00007",
	warning: "#a00008",
	error: "#a00009",
	mdLink: "#a0000a",
	mdCode: "#a0000b",
	selectedBg: "#200040",
	toolPendingBg: "#303030",
	borderMuted: "#a0000c",
	mdHeading: "#a0000d",
});

/** A pi theme double: `colors` and `getColorMode()`, which is all the package reads. */
export function fakeTheme(
	colors: Readonly<Record<string, string>> = FAKE_COLORS,
	mode: TerminalColorMode = "truecolor",
): ThemeSource {
	const parsed: Record<string, Color> = {};
	for (const [token, hex] of Object.entries(colors)) {
		parsed[token] = parseColor(hex);
	}
	return { colors: parsed, getColorMode: () => mode };
}

/** A TUI double: a terminal height and a count of `requestRender()` calls. */
export interface FakeTui {
	readonly tui: TUI;
	rows: number;
	renders(): number;
}

export function fakeTui(rows: number): FakeTui {
	let renders = 0;
	const state = {
		rows,
		renders: () => renders,
		tui: undefined as unknown as TUI,
	};
	state.tui = {
		terminal: {
			get rows() {
				return state.rows;
			},
		},
		requestRender() {
			renders += 1;
		},
	} as unknown as TUI;
	return state;
}

/** What a `ui.custom` call looked like, and the component it produced. */
export interface ShownOverlay {
	readonly component: Component & { dispose?(): void };
	readonly options:
		| {
				overlay?: boolean;
				overlayOptions?: OverlayOptions | (() => OverlayOptions);
				blocked?: { kind: string; message: string };
		  }
		| undefined;
}

export interface FakeHost {
	readonly host: DialogHost;
	/** The overlay on screen, once the factory's promise has resolved. */
	shown(): ShownOverlay | undefined;
	/** How many components pi disposed. */
	disposed(): number;
	/** How many times `ui.custom` was called. */
	calls(): number;
}

/**
 * `ui.custom` as pi 1.5.2's interactive mode implements it for overlays: the factory's
 * component is shown unless the dialog already closed, `done` resolves once and disposes the
 * component, and a throwing factory rejects.
 */
export function fakeHost(
	tui: TUI,
	theme: ThemeSource,
	mode: DialogHost["mode"] = "tui",
): FakeHost {
	let shown: ShownOverlay | undefined;
	let disposed = 0;
	let calls = 0;
	const custom = <T>(
		factory: (
			tui: TUI,
			theme: Theme,
			keybindings: KeybindingsManager,
			done: (result: T) => void,
		) => ShownOverlay["component"] | Promise<ShownOverlay["component"]>,
		options?: ShownOverlay["options"],
	): Promise<T> => {
		calls += 1;
		return new Promise<T>((resolve, reject) => {
			let closed = false;
			let component: ShownOverlay["component"] | undefined;
			const close = (result: T) => {
				if (closed) return;
				closed = true;
				if (component !== undefined) {
					shown = undefined;
					component.dispose?.();
					disposed += 1;
				}
				resolve(result);
			};
			Promise.resolve()
				.then(() =>
					factory(
						tui,
						theme as unknown as Theme,
						undefined as unknown as KeybindingsManager,
						close,
					),
				)
				.then((created) => {
					if (closed) return;
					component = created;
					shown = { component: created, options };
				})
				.catch(reject);
		});
	};
	return {
		host: { mode, ui: { custom } },
		shown: () => shown,
		disposed: () => disposed,
		calls: () => calls,
	};
}

/** `text` without the style sequences this package writes. */
export function stripStyles(text: string): string {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping SGR escapes
	return text.replace(/\x1b\[[0-9;]*m/g, "");
}

/** Let promise callbacks that are already queued run. */
export async function flushPromises(): Promise<void> {
	for (let turn = 0; turn < 3; turn += 1) {
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
}
