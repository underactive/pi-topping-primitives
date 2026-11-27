/**
 * The pi side of a parity run: mount one converted component in the runtime,
 * play the case's key and mouse script, and capture a frame per step.
 *
 * React, the runtime and the generated modules are all resolved from the
 * generated directory, never from this package. A converted component and the
 * host that mounts it must share one copy of React and one copy of the runtime
 * context, and the copy that matters is the one the consumer ships.
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
	StdinBuffer,
	type TuiMouseEvent,
	type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { RUNTIME_PACKAGE } from "../port/rules.js";
import { loadCase, type ParityCase } from "./case.js";
import { installDeterminism } from "./determinism.js";
import { type Frame, type FrameCell, frameFromCells } from "./frames.js";
import { createMouseRouter } from "./mouse.js";

/** How long a step may keep committing before the run gives up. */
const SETTLE_LIMIT_MS = 10_000;

/** The part of the runtime's `Mounted` the runner drives. */
export interface ParityMounted {
	cells(): readonly (readonly FrameCell[])[];
	input(data: string): void;
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined;
	unmount(): void;
}

/**
 * The part of `@underactive/pi-topping-opentui/host` the runner calls. The
 * runtime is loaded from the consumer at run time, so this is the whole of what
 * the two packages assume about each other; the compiled-condition tests hold
 * the runtime's real declarations against it.
 */
export interface ParityHostModule {
	mountOpenTui(
		element: unknown,
		options: {
			width: number;
			height: number;
			theme: unknown;
			onCommit?: () => void;
			onExit?: () => void;
		},
	): ParityMounted;
}

/** The part of `@underactive/pi-topping-opentui/theme` the runner reads. */
export interface ParityThemeModule {
	theme: Readonly<Record<string, string>>;
	MOCKUP_PALETTE: unknown;
}

/** The one React function the wrapper element needs. */
interface ReactModule {
	createElement(
		type: unknown,
		props: Record<string, unknown> | null,
		...children: unknown[]
	): unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** Import `specifier` the way a module in the generated directory would. */
async function importFrom(
	parent: string,
	specifier: string,
): Promise<Record<string, unknown>> {
	let resolved: string;
	try {
		resolved = createRequire(parent).resolve(specifier);
	} catch {
		throw new Error(
			`cannot resolve "${specifier}" from ${parent}: the repository that holds the generated files must have ${RUNTIME_PACKAGE} installed`,
		);
	}
	return (await import(pathToFileURL(resolved).href)) as Record<
		string,
		unknown
	>;
}

/** Import a generated module by its path under the generated directory. */
async function importGenerated(
	outDir: string,
	module: string,
): Promise<Record<string, unknown>> {
	const file = join(outDir, ...`${module}.ts`.split("/"));
	if (!existsSync(file)) {
		throw new Error(
			`no generated module ${module}.ts in ${outDir}: add its source to the manifest's "files" and run the port`,
		);
	}
	return (await import(pathToFileURL(file).href)) as Record<string, unknown>;
}

/**
 * Render one case and return its frames, one per step.
 *
 * Call it once per process. It pins the clock, the time zone and
 * `Math.random` while it runs, and a generated module that draws random
 * numbers while it loads is only evaluated the first time it is imported; a
 * second case in the same process would see that module's first draw.
 * {@link runCaseInChild} gives each case a process of its own.
 *
 * Input goes through pi-tui's `StdinBuffer`, so a step's bytes are split into
 * key sequences exactly as Pi splits them before a component sees one. A step
 * is settled when the buffer is empty and the runtime has committed nothing
 * across two turns of the event loop; no fixed sleep is involved. A step's
 * `waitMs`, when present, is then waited in real time and the step is settled
 * again.
 *
 * @param outDir the consumer's generated directory, the manifest's `out`.
 * @param parityCase a case, or the path of a case file.
 * @throws Error when a module or export is missing, a step never settles, or
 *   the component throws from a key handler or while rendering; the message
 *   names the case and the step, and `cause` holds what was thrown.
 */
export async function runCase(
	outDir: string,
	parityCase: ParityCase | string,
): Promise<Frame[]> {
	const loaded =
		typeof parityCase === "string" ? loadCase(parityCase) : parityCase;
	const directory = resolve(outDir);
	const anchor = join(directory, ...`${loaded.module}.ts`.split("/"));
	const restore = installDeterminism();
	const stdin = new StdinBuffer();
	let mounted: ParityMounted | undefined;
	try {
		const react = (await importFrom(anchor, "react")) as Partial<ReactModule>;
		const host = (await importFrom(
			anchor,
			`${RUNTIME_PACKAGE}/host`,
		)) as Partial<ParityHostModule>;
		const themeModule = (await importFrom(
			anchor,
			`${RUNTIME_PACKAGE}/theme`,
		)) as Partial<ParityThemeModule>;
		if (
			typeof react.createElement !== "function" ||
			typeof host.mountOpenTui !== "function" ||
			!isRecord(themeModule.theme) ||
			!isRecord(themeModule.MOCKUP_PALETTE)
		) {
			throw new Error(
				`${RUNTIME_PACKAGE} does not export mountOpenTui, theme and MOCKUP_PALETTE: this tool and the installed runtime are different versions`,
			);
		}

		// The first generated module is about to load: restart the sequence.
		installDeterminism();
		const component = (await importGenerated(directory, loaded.module))[
			loaded.export
		];
		if (component === undefined) {
			throw new Error(
				`${loaded.module}.ts has no export "${loaded.export}" (case ${loaded.name})`,
			);
		}
		const props: Record<string, unknown> = { onDone: () => {} };
		for (const [key, source] of Object.entries(loaded.props)) {
			if ("import" in source) {
				const [module, name] = source.import;
				const value = (await importGenerated(directory, module))[name];
				if (value === undefined) {
					throw new Error(
						`${module}.ts has no export "${name}" (prop "${key}" of case ${loaded.name})`,
					);
				}
				props[key] = value;
			} else {
				props[key] = source.value;
			}
		}

		let commits = 0;
		// The same wrapper as the mockup's entry files and the golden generator.
		const element = react.createElement(
			"box",
			{
				width: "100%",
				height: "100%",
				alignItems: "center",
				justifyContent: "center",
				backgroundColor: themeModule.theme.backdrop,
			},
			react.createElement(component, props),
		);
		const surface = host.mountOpenTui(element, {
			width: loaded.width,
			height: loaded.height,
			theme: themeModule.MOCKUP_PALETTE,
			onCommit: () => {
				commits += 1;
			},
		});
		mounted = surface;

		/** Name the case and the step in whatever the component threw. */
		const stepError = (label: string, error: unknown): Error =>
			new Error(
				`case ${loaded.name}: step "${label}" failed: ${error instanceof Error ? error.message : String(error)}`,
				{ cause: error },
			);
		// A key handler that throws does so out of `input()`. A sequence the
		// buffer releases on its timer would turn that into an uncaught
		// exception, so the error is kept and raised from the step instead.
		let thrown: { readonly error: unknown } | undefined;
		const mouse = createMouseRouter(surface, loaded.width, loaded.height);
		const deliver = (sequence: string): void => {
			try {
				if (!mouse(sequence)) surface.input(sequence);
			} catch (error) {
				thrown ??= { error };
			}
		};
		const raise = (label: string): void => {
			if (thrown !== undefined) throw stepError(label, thrown.error);
		};
		stdin.on("data", deliver);
		// Pi hands a paste to the focused component wrapped in its markers again.
		stdin.on("paste", (content) => deliver(`\x1b[200~${content}\x1b[201~`));

		const settle = async (label: string): Promise<void> => {
			const deadline = performance.now() + SETTLE_LIMIT_MS;
			let quietTurns = 0;
			let seen = commits;
			while (quietTurns < 2) {
				await new Promise<void>((done) => setImmediate(done));
				raise(label);
				// A lone escape stays in the buffer until pi-tui's own timer
				// releases it; the step is not over while it is still there.
				if (commits === seen && stdin.getBuffer() === "") {
					quietTurns += 1;
				} else {
					quietTurns = 0;
					seen = commits;
				}
				if (performance.now() > deadline) {
					throw new Error(
						`case ${loaded.name}: step "${label}" did not settle within ${SETTLE_LIMIT_MS / 1000} s: the component keeps rendering, or the step's data ends inside an escape sequence`,
					);
				}
			}
		};

		// Pi displays the initial frame before delivering input, even if the first
		// recorded step is a mouse event rather than an empty initial step.
		try {
			surface.cells();
		} catch (error) {
			throw stepError(loaded.steps[0]?.[0] ?? "initial", error);
		}
		const frames: Frame[] = [];
		for (const [label, data, waitMs] of loaded.steps) {
			if (data !== "") stdin.process(data);
			raise(label);
			await settle(label);
			if (waitMs !== undefined && waitMs > 0) {
				await new Promise<void>((done) => setTimeout(done, waitMs));
				await settle(label);
			}
			let cells: ReturnType<ParityMounted["cells"]>;
			try {
				// The runtime rethrows an uncaught render error from here, so a
				// component that crashed cannot pass for a blank frame.
				cells = surface.cells();
			} catch (error) {
				throw stepError(label, error);
			}
			frames.push(frameFromCells(label, cells));
		}
		return frames;
	} finally {
		mounted?.unmount();
		stdin.destroy();
		restore();
	}
}
