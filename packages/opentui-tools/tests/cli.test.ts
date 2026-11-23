// The command line, driven through `main` with captured output. Parity cases
// run in child processes exactly as they do from the installed command.
import assert from "node:assert/strict";
import {
	appendFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { main } from "../src/cli/main.js";
import { loadFrames, serializeFrames } from "../src/parity/index.js";
import {
	FIXTURE,
	fixtureManifest,
	linkWorkspaceRuntime,
	listTree,
	OUT,
	PACKAGE_ROOT,
	tempDir,
	writeManifest,
} from "./support.js";

interface Cleanup {
	after(fn: () => void): void;
}

interface Run {
	code: number;
	stdout: string;
	stderr: string;
}

async function run(cwd: string, ...argv: string[]): Promise<Run> {
	let stdout = "";
	let stderr = "";
	const code = await main(argv, {
		cwd,
		stdout: (text) => {
			stdout += text;
		},
		stderr: (text) => {
			stderr += text;
		},
	});
	return { code, stdout, stderr };
}

/** A consumer with a manifest, its own copy of the mockup, and the runtime. */
function consumer(
	t: Cleanup,
	overrides: Record<string, unknown> = {},
): { cwd: string; mockup: string } {
	const root = tempDir(t, "cli");
	const mockup = join(root, "mockup");
	cpSync(FIXTURE, mockup, { recursive: true });
	const cwd = join(root, "consumer");
	mkdirSync(cwd);
	linkWorkspaceRuntime(cwd);
	writeManifest(
		cwd,
		fixtureManifest({
			source: "../mockup/src",
			parity: "../mockup/parity",
			...overrides,
		}),
	);
	return { cwd, mockup };
}

// ── Help and usage ─────────────────────────────────────────────────────────

test("--help explains how to port and how to check parity", async (t) => {
	const { code, stdout, stderr } = await run(tempDir(t, "help"), "--help");
	assert.equal(code, 0);
	assert.equal(stderr, "");
	for (const expected of [
		"pi-topping-opentui port   [--manifest <file>]",
		"pi-topping-opentui port   --check [--offline] [--manifest <file>]",
		"pi-topping-opentui parity [--case <name>]... [--frames <dir>]",
		"opentui-port.json",
		'"source": "../pi-topping-mockups/src"',
		'"out": "src/ui/generated"',
		"dataModules",
		"Exit codes",
		"pi-topping-opentui port --check --offline",
		"pi-topping-opentui parity --case topping-settings",
	]) {
		assert.ok(stdout.includes(expected), `help should mention: ${expected}`);
	}
	const widest = Math.max(...stdout.split("\n").map((line) => line.length));
	assert.ok(widest <= 80, `help must fit 80 columns, widest line is ${widest}`);

	assert.equal((await run(tempDir(t, "help"), "-h")).stdout, stdout);
	assert.equal((await run(tempDir(t, "help"), "help")).stdout, stdout);
});

test("--version prints the package version", async (t) => {
	const { version } = JSON.parse(
		readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8"),
	) as { version: string };
	const result = await run(tempDir(t, "version"), "--version");
	assert.deepEqual(result, { code: 0, stdout: `${version}\n`, stderr: "" });
});

test("wrong usage exits 2 and points at --help", async (t) => {
	const cwd = tempDir(t, "usage");
	const table: readonly (readonly [string[], string])[] = [
		[[], "no command: expected port or parity"],
		[["build"], 'unknown command "build": expected port or parity'],
		[["port", "extra"], 'unexpected argument "extra"'],
		[["port", "--offline"], "--offline only applies to port --check"],
		[["port", "--case", "x"], "--case and --frames only apply to parity"],
		[["parity", "--check"], "--check and --offline only apply to port"],
		[["port", "--nope"], "Unknown option '--nope'"],
	];
	for (const [argv, message] of table) {
		const result = await run(cwd, ...argv);
		assert.equal(result.code, 2, argv.join(" "));
		assert.equal(result.stdout, "");
		assert.ok(result.stderr.includes(message), result.stderr);
		assert.ok(
			result.stderr.endsWith("Run pi-topping-opentui --help for usage.\n"),
		);
	}
});

test("a missing or invalid manifest exits 2 with every problem", async (t) => {
	const cwd = tempDir(t, "nomanifest");
	const missing = await run(cwd, "port");
	assert.equal(missing.code, 2);
	assert.match(
		missing.stderr,
		/opentui-port\.json:\n {2}cannot read the manifest/,
	);

	writeManifest(cwd, { source: "s", out: "s", files: ["a.jsx"], surprise: 1 });
	const invalid = await run(cwd, "port", "--check");
	assert.equal(invalid.code, 2);
	assert.match(invalid.stderr, /unknown key "surprise"/);
	assert.match(invalid.stderr, /"out" and "source" must be separate/);
	assert.match(
		invalid.stderr,
		/"files": "a\.jsx" must be a \.ts or \.tsx path/,
	);
});

test("--manifest reads a manifest from another place, relative to the cwd", async (t) => {
	const { cwd } = consumer(t);
	const elsewhere = tempDir(t, "elsewhere");
	const result = await run(
		elsewhere,
		"port",
		"--manifest",
		join(cwd, "opentui-port.json"),
	);
	assert.equal(result.code, 0, result.stderr);
	assert.ok(
		existsSync(join(cwd, OUT, "ui.ts")),
		"out is relative to the manifest",
	);
});

// ── port ───────────────────────────────────────────────────────────────────

test("port writes the files, and a second run changes nothing", async (t) => {
	const { cwd } = consumer(t);
	const first = await run(cwd, "port");
	assert.deepEqual(first, {
		code: 0,
		stdout:
			"ported 5 files from ../mockup/src to src/ui/generated: 5 written, 0 unchanged, 0 removed\n",
		stderr: "",
	});
	assert.equal(listTree(join(cwd, OUT)).length, 5);

	const second = await run(cwd, "port");
	assert.equal(
		second.stdout,
		"ported 5 files from ../mockup/src to src/ui/generated: 0 written, 5 unchanged, 0 removed\n",
	);
});

test("port refuses an unsupported construct, lists file:line, and writes nothing", async (t) => {
	const { cwd, mockup } = consumer(t);
	const file = join(mockup, "src", "ui.tsx");
	const line = readFileSync(file, "utf8").split("\n").length;
	appendFileSync(
		file,
		"export const Field = () => <input />;\nexport const Area = () => <box onKeyDown={() => {}} />;\n",
	);
	const result = await run(cwd, "port");
	assert.equal(result.code, 1);
	assert.equal(result.stdout, "");
	assert.equal(
		result.stderr,
		[
			"2 unsupported constructs; nothing was written:",
			`  ui.tsx:${line} unsupported intrinsic <input>`,
			`  ui.tsx:${line + 1} unsupported <box> prop "onKeyDown"`,
			"",
		].join("\n"),
	);
	assert.ok(!existsSync(join(cwd, OUT)));
});

test("port refuses to share out with a hand-written file", async (t) => {
	const { cwd } = consumer(t);
	mkdirSync(join(cwd, OUT), { recursive: true });
	writeFileSync(join(cwd, OUT, "adapter.ts"), "export {};\n");
	const result = await run(cwd, "port");
	assert.equal(result.code, 1);
	assert.match(
		result.stderr,
		/src\/ui\/generated holds 1 file this tool did not generate; nothing was written\..*\n {2}adapter\.ts\n/,
	);
	assert.deepEqual(listTree(join(cwd, OUT)), ["adapter.ts"]);
});

// ── port --check ───────────────────────────────────────────────────────────

test("port --check passes on a fresh port, offline and in full", async (t) => {
	const { cwd } = consumer(t);
	await run(cwd, "port");
	assert.deepEqual(await run(cwd, "port", "--check"), {
		code: 0,
		stdout:
			"full check (converted again and compared): 5 generated files in src/ui/generated, all as generated\n",
		stderr: "",
	});
	assert.deepEqual(await run(cwd, "port", "--check", "--offline"), {
		code: 0,
		stdout:
			"offline check (body hashes and file set): 5 generated files in src/ui/generated, all as generated\n",
		stderr: "",
	});
});

test("port --check --offline exits 1 on a hand-edited file", async (t) => {
	const { cwd } = consumer(t);
	await run(cwd, "port");
	appendFileSync(join(cwd, OUT, "counter.ts"), "// tweak\n");
	const result = await run(cwd, "port", "--check", "--offline");
	assert.equal(result.code, 1);
	assert.equal(result.stdout, "");
	assert.equal(
		result.stderr,
		[
			"offline check (body hashes and file set): 1 problem in src/ui/generated:",
			"  counter.ts was edited by hand: its body no longer matches the hash in its header",
			"Change the mockup, not the generated files, then run: pi-topping-opentui port",
			"",
		].join("\n"),
	);
});

test("port --check exits 1 on a stale file that the offline check cannot see", async (t) => {
	const { cwd, mockup } = consumer(t);
	await run(cwd, "port");
	appendFileSync(join(mockup, "src", "data.ts"), "export const MORE = 1;\n");

	assert.equal((await run(cwd, "port", "--check", "--offline")).code, 0);
	const full = await run(cwd, "port", "--check");
	assert.equal(full.code, 1);
	assert.match(
		full.stderr,
		/full check \(converted again and compared\): 1 problem in src\/ui\/generated:\n {2}data\.ts is stale: data\.ts changed after the last port\n/,
	);

	assert.equal((await run(cwd, "port")).code, 0);
	assert.equal((await run(cwd, "port", "--check")).code, 0);
});

// ── parity ─────────────────────────────────────────────────────────────────

test("parity runs each case in its own process and matches the golden", async (t) => {
	const { cwd } = consumer(t);
	await run(cwd, "port");
	const frames = join(cwd, "frames");
	const result = await run(cwd, "parity", "--frames", "frames");
	assert.equal(result.code, 0, result.stderr + result.stdout);
	assert.equal(result.stderr, "");
	const lines = result.stdout.trimEnd().split("\n");
	assert.equal(
		lines[0],
		`case counter: matches the golden (node ${process.version})`,
	);
	assert.equal(
		lines[1],
		"frame  0 initial                     char rows differing: 0  style cells differing: 0",
	);
	assert.equal(lines.length, 10, "a header, seven frames, a total, a summary");
	assert.equal(
		lines[8],
		"TOTAL 7 golden / 7 rendered frames  char rows differing: 0  style cells differing: 0",
	);
	assert.equal(lines[9], "parity: 1 case, all match");
	// --frames saved what was rendered, in the golden's file form.
	assert.equal(loadFrames(join(frames, "counter.json")).length, 7);
});

test("parity exits 1 on any differing cell and shows where", async (t) => {
	const { cwd, mockup } = consumer(t);
	await run(cwd, "port");
	// Move the golden one character and one colour away from what is rendered.
	const goldenFile = join(mockup, "parity", "golden", "counter.json");
	const golden = loadFrames(goldenFile).map((frame) => ({
		label: frame.label,
		chars: frame.chars,
		colors: frame.colors.map((row) => [...row]),
	}));
	const second = golden[1];
	assert.ok(second);
	second.chars = second.chars.replace("Beta", "Bela");
	const cells = second.colors[2];
	assert.ok(cells);
	cells[5] = "#000000/#ffffff/3";
	writeFileSync(goldenFile, serializeFrames(golden));

	const result = await run(cwd, "parity");
	assert.equal(result.code, 1);
	const out = result.stdout;
	assert.match(out, /^case counter: DIFFERS from the golden/);
	assert.match(
		out,
		/frame {2}1 down\s+char rows differing: 1 {2}style cells differing: 1\n/,
	);
	assert.match(
		out,
		/TOTAL 7 golden \/ 7 rendered frames {2}char rows differing: 1 {2}style cells differing: 1\n/,
	);
	assert.match(
		out,
		/frame 1 \(down\) row 5 column 9\n {4}golden {3}\|.*Bela.*\|\n {4}rendered \|.*Beta.*\|\n/,
	);
	assert.match(
		out,
		/frame 1 \(down\) row 2 column 5 style fg\/bg\/attrs: golden #000000\/#ffffff\/3, rendered #565f89\/#1a1c1d\/0\n/,
	);
	assert.match(out, /parity: 1 case, 1 failed\n$/);
});

test("parity --case selects cases, and a case that cannot run fails the run", async (t) => {
	const { cwd } = consumer(t);
	await run(cwd, "port");
	const one = await run(cwd, "parity", "--case", "counter");
	assert.equal(one.code, 0);

	const absent = await run(
		cwd,
		"parity",
		"--case",
		"counter",
		"--case",
		"nope",
	);
	assert.equal(absent.code, 1);
	assert.match(
		absent.stderr,
		/case nope: could not run\n.*nope\.json: cannot read the frame file/,
	);
	assert.match(absent.stdout, /parity: 2 cases, 1 failed\n$/);
});

test("parity reports a case whose process fails, with the child's reason", async (t) => {
	const { cwd } = consumer(t);
	// Nothing was ported: the generated module the case names does not exist.
	const result = await run(cwd, "parity");
	assert.equal(result.code, 1);
	assert.match(
		result.stderr,
		/case counter: could not run\n.*no generated module counter\.ts in /,
	);
});

test("parity with no cases is a usage error", async (t) => {
	const { cwd } = consumer(t, { cases: [] });
	const result = await run(cwd, "parity");
	assert.equal(result.code, 2);
	assert.match(result.stderr, /no parity cases/);
});
