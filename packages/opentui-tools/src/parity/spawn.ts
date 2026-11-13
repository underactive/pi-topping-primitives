/**
 * One case, one process. A generated module may draw random numbers while it
 * loads, and a module loads once per process, so only a fresh process gives
 * every case the same starting sequence the golden generator had.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Frame, loadFrames } from "./frames.js";

/** Options for {@link runCaseInChild}. */
export interface ChildOptions {
	/**
	 * Node options for the child, before the script. Default:
	 * {@link defaultNodeArguments}.
	 */
	readonly nodeArguments?: readonly string[];
	/** Kill the child after this long. Default: five minutes. */
	readonly timeoutMs?: number;
}

/** What a child run produced. */
export interface ChildRun {
	readonly frames: Frame[];
	/** Everything the child wrote to stdout and stderr, such as React warnings. */
	readonly output: string;
}

/**
 * Options that decide how the child loads modules, keyed by every spelling Node
 * accepts and mapped to the long one. Only the long spelling takes `=value`.
 */
const LOADER_OPTIONS: Readonly<Record<string, string>> = {
	"--import": "--import",
	"--require": "--require",
	"-r": "--require",
	"--loader": "--loader",
	"--experimental-loader": "--experimental-loader",
	"--conditions": "--conditions",
	"-C": "--conditions",
};

/**
 * Whether this module is the compiled build. The source runs only inside the
 * workspace, under a loader hook the parent process was started with.
 */
function isCompiled(): boolean {
	return import.meta.url.endsWith(".js");
}

/**
 * The Node options a case's process needs.
 *
 * The loader options of the current process are passed on, so a hook the parent
 * runs under also covers the child. The compiled build adds
 * `--conditions=compiled`: the child imports the runtime package from
 * `node_modules`, where Node refuses to strip types, so it must be given the
 * package's JavaScript and not its TypeScript source.
 */
export function defaultNodeArguments(
	execArgv: readonly string[] = process.execArgv,
): string[] {
	const passed: string[] = [];
	const add = (option: string): void => {
		if (!passed.includes(option)) passed.push(option);
	};
	for (let index = 0; index < execArgv.length; index += 1) {
		const argument = execArgv[index] ?? "";
		const [name = "", inline] = argument.split(/=(.*)/s, 2);
		const option = Object.hasOwn(LOADER_OPTIONS, name)
			? LOADER_OPTIONS[name]
			: undefined;
		if (option === undefined) continue;
		const value = inline ?? execArgv[index + 1];
		if (inline === undefined) index += 1;
		if (value !== undefined) add(`${option}=${value}`);
	}
	if (isCompiled()) add("--conditions=compiled");
	// Type stripping still announces itself on the oldest supported Node.
	add("--disable-warning=ExperimentalWarning");
	return passed;
}

/**
 * Render one case in a new Node process and return its frames.
 *
 * @param outDir the consumer's generated directory, the manifest's `out`.
 * @param caseFile path of the case file.
 * @throws Error with the child's output when it fails or times out.
 */
export function runCaseInChild(
	outDir: string,
	caseFile: string,
	options: ChildOptions = {},
): Promise<ChildRun> {
	const script = fileURLToPath(
		new URL(isCompiled() ? "./child.js" : "./child.ts", import.meta.url),
	);
	const scratch = mkdtempSync(join(tmpdir(), "pi-topping-opentui-"));
	const framesFile = join(scratch, "frames.json");
	const timeoutMs = options.timeoutMs ?? 300_000;

	// The golden generator runs in UTC; the variable must be set before the
	// child starts so that no date is ever formatted in the local zone. The
	// test runner's own marker must not leak into a process that is not a test.
	const { NODE_TEST_CONTEXT: _testContext, ...inherited } = process.env;
	const child = spawn(
		process.execPath,
		[
			...(options.nodeArguments ?? defaultNodeArguments()),
			script,
			resolve(outDir),
			resolve(caseFile),
			framesFile,
		],
		{ env: { ...inherited, TZ: "UTC" }, stdio: ["ignore", "pipe", "pipe"] },
	);

	return new Promise<ChildRun>((done, fail) => {
		let output = "";
		let timedOut = false;
		child.stdout.on("data", (chunk: Buffer) => {
			output += chunk.toString("utf8");
		});
		child.stderr.on("data", (chunk: Buffer) => {
			output += chunk.toString("utf8");
		});
		const timer = setTimeout(() => {
			timedOut = true;
			child.kill("SIGKILL");
		}, timeoutMs);
		const finish = (action: () => void): void => {
			clearTimeout(timer);
			try {
				action();
			} finally {
				rmSync(scratch, { recursive: true, force: true });
			}
		};
		child.on("error", (error) => {
			finish(() => fail(error));
		});
		child.on("close", (code) => {
			finish(() => {
				if (timedOut) {
					fail(
						new Error(
							`${caseFile}: no result after ${timeoutMs / 1000} s\n${output}`.trimEnd(),
						),
					);
				} else if (code !== 0) {
					fail(new Error(output.trimEnd() || `${caseFile}: exit ${code}`));
				} else {
					done({ frames: loadFrames(framesFile), output: output.trimEnd() });
				}
			});
		});
	});
}
