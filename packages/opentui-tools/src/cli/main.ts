/**
 * The command line, as a function: arguments in, exit code out, all output
 * through `io`. The executable in `index.ts` is one call to this.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { diffFrames, formatDiff } from "../parity/diff.js";
import { loadFrames, serializeFrames } from "../parity/frames.js";
import { runCaseInChild } from "../parity/spawn.js";
import { check, formatProblem } from "../port/check.js";
import { convert, writeGenerated } from "../port/convert.js";
import { formatIssue } from "../port/convert-source.js";
import {
	isManifestError,
	loadManifest,
	MANIFEST_FILE,
	type PortManifest,
} from "../port/manifest.js";
import { helpText } from "./help.js";

/** Where the CLI writes and which directory relative paths start from. */
export interface CliIo {
	/** Receives results. Each call is one or more whole lines. */
	readonly stdout: (text: string) => void;
	/** Receives errors and usage messages. */
	readonly stderr: (text: string) => void;
	/** The directory `--manifest` and `--frames` are relative to. */
	readonly cwd: string;
}

/** Exit codes, as documented in `--help`. */
const EXIT_OK = 0;
const EXIT_DIFFERENT = 1;
const EXIT_USAGE = 2;

function packageVersion(): string {
	const manifest = JSON.parse(
		readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
	) as { version?: unknown };
	return typeof manifest.version === "string" ? manifest.version : "0.0.0";
}

/** `one file` / `two files`. */
function count(amount: number, noun: string): string {
	return `${amount} ${noun}${amount === 1 ? "" : "s"}`;
}

/**
 * A path as the manifest's reader would write it: relative to the manifest
 * while that stays short, absolute once it would be a climb of `../`.
 */
function shown(manifest: PortManifest, path: string): string {
	const short = relative(manifest.root, path) || ".";
	return short.startsWith(`..${sep}..${sep}..`) ? path : short;
}

function runPort(manifest: PortManifest, io: CliIo): number {
	const result = convert(manifest);
	if (result.issues.length > 0) {
		io.stderr(
			`${[
				`${count(result.issues.length, "unsupported construct")}; nothing was written:`,
				...result.issues.map((issue) => `  ${formatIssue(issue)}`),
			].join("\n")}\n`,
		);
		return EXIT_DIFFERENT;
	}
	const report = writeGenerated(manifest, result);
	if (report.foreign.length > 0) {
		io.stderr(
			`${[
				`${shown(manifest, manifest.outDir)} holds ${count(report.foreign.length, "file")} this tool did not generate; nothing was written. Move them out: "out" is for generated files only.`,
				...report.foreign.map((path) => `  ${path}`),
			].join("\n")}\n`,
		);
		return EXIT_DIFFERENT;
	}
	io.stdout(
		`ported ${count(result.files.length, "file")} from ${shown(manifest, manifest.sourceDir)} to ${shown(manifest, manifest.outDir)}: ${report.written.length} written, ${report.unchanged.length} unchanged, ${report.removed.length} removed\n`,
	);
	return EXIT_OK;
}

function runCheck(manifest: PortManifest, offline: boolean, io: CliIo): number {
	const result = check(manifest, { offline });
	const scope = offline
		? "offline check (body hashes and file set)"
		: "full check (converted again and compared)";
	if (result.ok) {
		io.stdout(
			`${scope}: ${count(result.expected, "generated file")} in ${shown(manifest, manifest.outDir)}, all as generated\n`,
		);
		return EXIT_OK;
	}
	io.stderr(
		`${[
			`${scope}: ${count(result.problems.length, "problem")} in ${shown(manifest, manifest.outDir)}:`,
			...result.problems.map((problem) => `  ${formatProblem(problem)}`),
			"Change the mockup, not the generated files, then run: pi-topping-opentui port",
		].join("\n")}\n`,
	);
	return EXIT_DIFFERENT;
}

async function runParity(
	manifest: PortManifest,
	selected: readonly string[] | undefined,
	framesDir: string | undefined,
	io: CliIo,
): Promise<number> {
	const names = selected ?? manifest.cases;
	if (names.length === 0) {
		io.stderr(
			`no parity cases: list them in the manifest's "cases", or pass --case <name>\n`,
		);
		return EXIT_USAGE;
	}
	let failed = 0;
	for (const name of names) {
		const caseFile = join(manifest.parityDir, "cases", `${name}.json`);
		const goldenFile = join(manifest.parityDir, "golden", `${name}.json`);
		try {
			const golden = loadFrames(goldenFile);
			const run = await runCaseInChild(manifest.outDir, caseFile);
			if (framesDir !== undefined) {
				mkdirSync(framesDir, { recursive: true });
				writeFileSync(
					join(framesDir, `${name}.json`),
					serializeFrames(run.frames),
				);
			}
			const diff = diffFrames(golden, run.frames);
			io.stdout(
				`case ${name}: ${diff.equal ? "matches the golden" : "DIFFERS from the golden"} (node ${process.version})\n${formatDiff(diff)}\n`,
			);
			if (run.output !== "") {
				io.stdout(`output of the run:\n${run.output}\n`);
			}
			if (!diff.equal) failed += 1;
		} catch (error) {
			failed += 1;
			io.stderr(
				`case ${name}: could not run\n${error instanceof Error ? error.message : String(error)}\n`,
			);
		}
	}
	io.stdout(
		`parity: ${count(names.length, "case")}, ${failed === 0 ? "all match" : `${failed} failed`}\n`,
	);
	return failed === 0 ? EXIT_OK : EXIT_DIFFERENT;
}

/**
 * Run the CLI.
 *
 * @param argv the arguments after the program name.
 * @returns the exit code: 0 done, 1 something differs or is unsupported,
 *   2 bad usage or manifest.
 */
export async function main(
	argv: readonly string[],
	io: Partial<CliIo> = {},
): Promise<number> {
	const out: CliIo = {
		stdout: io.stdout ?? ((text) => void process.stdout.write(text)),
		stderr: io.stderr ?? ((text) => void process.stderr.write(text)),
		cwd: io.cwd ?? process.cwd(),
	};
	const usage = (message: string): number => {
		out.stderr(`${message}\nRun pi-topping-opentui --help for usage.\n`);
		return EXIT_USAGE;
	};

	let parsed: ReturnType<typeof parse>;
	try {
		parsed = parse(argv);
	} catch (error) {
		return usage(error instanceof Error ? error.message : String(error));
	}
	const { values, positionals } = parsed;
	const [command, ...extra] = positionals;

	if (values.help === true || command === "help") {
		out.stdout(helpText(packageVersion()));
		return EXIT_OK;
	}
	if (values.version === true) {
		out.stdout(`${packageVersion()}\n`);
		return EXIT_OK;
	}
	if (command === undefined) {
		return usage("no command: expected port or parity");
	}
	if (command !== "port" && command !== "parity") {
		return usage(`unknown command "${command}": expected port or parity`);
	}
	if (extra.length > 0) {
		return usage(`unexpected argument "${extra[0]}"`);
	}
	if (command === "port") {
		if (values.offline === true && values.check !== true) {
			return usage("--offline only applies to port --check");
		}
		if (values.case !== undefined || values.frames !== undefined) {
			return usage("--case and --frames only apply to parity");
		}
	} else if (values.check === true || values.offline === true) {
		return usage("--check and --offline only apply to port");
	}

	let manifest: PortManifest;
	try {
		manifest = loadManifest(resolve(out.cwd, values.manifest ?? MANIFEST_FILE));
	} catch (error) {
		if (!isManifestError(error)) throw error;
		out.stderr(`${error.message}\n`);
		return EXIT_USAGE;
	}

	if (command === "parity") {
		return runParity(
			manifest,
			values.case,
			values.frames === undefined ? undefined : resolve(out.cwd, values.frames),
			out,
		);
	}
	return values.check === true
		? runCheck(manifest, values.offline === true, out)
		: runPort(manifest, out);
}

function parse(argv: readonly string[]) {
	return parseArgs({
		args: [...argv],
		allowPositionals: true,
		strict: true,
		options: {
			manifest: { type: "string" },
			check: { type: "boolean" },
			offline: { type: "boolean" },
			case: { type: "string", multiple: true },
			frames: { type: "string" },
			help: { type: "boolean", short: "h" },
			version: { type: "boolean" },
		},
	});
}
