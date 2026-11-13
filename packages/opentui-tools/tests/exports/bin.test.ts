// The command as a consumer gets it: packed by npm, unpacked into a real
// `node_modules`, and started without a single Node flag.
//
// This is the install shape in which TypeScript source cannot run. Node will not
// strip types below `node_modules`, so everything the command touches there has
// to be JavaScript: the launcher, the CLI, the process a parity case runs in,
// and the runtime package that process imports. A workspace symlink hides all of
// that, because Node follows the link out of `node_modules` first.
//
// Hermetic: `npm pack --ignore-scripts` reads the tree and writes one archive;
// nothing is installed from a registry. Third-party dependencies are linked from
// this workspace.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import ts from "typescript";
import {
	FIXTURE,
	fixtureManifest,
	installedPackage,
	linkDependency,
	listTree,
	OUT,
	PACKAGE_ROOT,
	RUNTIME_ROOT,
	readSnapshots,
	tempDir,
	writeManifest,
} from "../support.ts";

const TOOLS = "@underactive/pi-topping-opentui-tools";
const RUNTIME = "@underactive/pi-topping-opentui";

interface Packed {
	/** The consumer repository. */
	consumer: string;
	/** Paths inside the tools tarball, relative to the package. */
	files: string[];
	/** The file npm would link as `node_modules/.bin/pi-topping-opentui`. */
	bin: string;
}

const state: { packed?: Packed } = {};

// Registered at file level, so it is removed once every test here has run.
const root = tempDir({ after: (fn) => after(fn) }, "tarball");

function packed(): Packed {
	assert.ok(state.packed, "the before hook did not finish");
	return state.packed;
}

/** `npm pack` a package without running its scripts; returns the tarball. */
function pack(packageDir: string, destination: string): string {
	const stdout = execFileSync(
		"npm",
		["pack", "--ignore-scripts", "--json", "--pack-destination", destination],
		{
			cwd: packageDir,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
			shell: process.platform === "win32",
		},
	);
	const [entry] = JSON.parse(stdout) as { filename: string }[];
	assert.ok(entry, "npm pack --json returned nothing");
	return join(destination, entry.filename);
}

/** Unpack a tarball where `npm install` would put the package. */
function unpack(tarball: string, consumer: string, name: string): string {
	const target = join(consumer, "node_modules", ...name.split("/"));
	mkdirSync(target, { recursive: true });
	execFileSync("tar", ["-xzf", tarball, "-C", target, "--strip-components=1"]);
	return target;
}

function readJson(path: string): Record<string, unknown> {
	return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

/** Run the installed command the way its `#!` line would. */
function command(...argv: string[]) {
	const { consumer, bin } = packed();
	// The test runner's marker must not leak into a process that is not a test.
	const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
	const result = spawnSync(process.execPath, [bin, ...argv], {
		cwd: consumer,
		encoding: "utf8",
		env,
	});
	return {
		code: result.status,
		stdout: result.stdout,
		stderr: result.stderr,
	};
}

before(() => {
	assert.ok(
		existsSync(join(RUNTIME_ROOT, "dist", "host", "index.js")),
		`${RUNTIME} has no dist/: build it first with \`npm run build -w ${RUNTIME}\` (the root \`npm test\` builds the packages in order)`,
	);
	const consumer = join(root, "consumer");
	mkdirSync(consumer);
	writeFileSync(
		join(consumer, "package.json"),
		`${JSON.stringify({ name: "consumer", private: true, type: "module" })}\n`,
	);

	const tools = unpack(pack(PACKAGE_ROOT, root), consumer, TOOLS);
	const runtime = unpack(pack(RUNTIME_ROOT, root), consumer, RUNTIME);

	// What `npm install` would fetch: each package's dependencies and peers.
	const needed = new Set<string>(["@types"]);
	for (const directory of [tools, runtime]) {
		const manifest = readJson(join(directory, "package.json"));
		for (const field of ["dependencies", "peerDependencies"]) {
			for (const name of Object.keys(manifest[field] ?? {})) {
				if (name !== RUNTIME) needed.add(name);
			}
		}
	}
	for (const name of needed) {
		linkDependency(consumer, name, installedPackage(name));
	}

	const bins = readJson(join(tools, "package.json")).bin as Record<
		string,
		string
	>;
	writeManifest(consumer, fixtureManifest());
	state.packed = {
		consumer,
		files: listTree(tools),
		bin: join(tools, bins["pi-topping-opentui"] ?? "missing"),
	};
});

test("the tarball carries the launcher, the compiled CLI and the case runner", () => {
	const { files, bin } = packed();
	for (const expected of [
		"bin/pi-topping-opentui.js",
		"dist/cli/index.js",
		"dist/parity/child.js",
		"dist/port/index.js",
		"dist/port/index.d.ts",
		"src/port/index.ts",
	]) {
		assert.ok(
			files.includes(expected),
			`missing from the tarball: ${expected}`,
		);
	}
	assert.ok(existsSync(bin), "package.json bin must name a packed file");
	assert.ok(readFileSync(bin, "utf8").startsWith("#!/usr/bin/env node\n"));
	assert.deepEqual(
		files.filter((file) => /^tests\/|\.test\.ts$|tsconfig/.test(file)),
		[],
	);
});

test("the package's own TypeScript cannot run from node_modules", () => {
	// The reason for everything else in this file. If Node ever lifts the
	// restriction this fails, and the launcher can be reconsidered.
	const { consumer } = packed();
	const source = join(
		consumer,
		"node_modules",
		TOOLS,
		"src",
		"cli",
		"index.ts",
	);
	const result = spawnSync(process.execPath, [source, "--help"], {
		encoding: "utf8",
	});
	assert.notEqual(result.status, 0);
	assert.match(result.stderr, /ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING/);
});

test("--help runs from the installed command with no Node flags", () => {
	const result = command("--help");
	assert.equal(result.code, 0, result.stderr);
	assert.match(result.stdout, /^pi-topping-opentui \d+\.\d+\.\d+\n/);
	assert.match(result.stdout, /\nUsage\n/);
	assert.equal(result.stderr, "");
});

test("port writes the same bytes the source build does", () => {
	const { consumer } = packed();
	const result = command("port");
	assert.equal(result.code, 0, result.stderr);
	assert.match(
		result.stdout,
		/^ported 5 files from .* to src\/ui\/generated: 5 written, 0 unchanged, 0 removed\n$/,
	);

	const snapshots = readSnapshots();
	assert.deepEqual(listTree(join(consumer, OUT)), [...snapshots.keys()]);
	for (const [path, expected] of snapshots) {
		assert.equal(
			readFileSync(join(consumer, OUT, ...path.split("/")), "utf8"),
			expected,
			`${path}: the compiled converter must give the snapshot's bytes`,
		);
	}
});

test("port --check passes, then catches a hand edit offline", () => {
	const { consumer } = packed();
	assert.equal(command("port", "--check").code, 0);
	assert.equal(command("port", "--check", "--offline").code, 0);

	appendFileSync(join(consumer, OUT, "ui.ts"), "// by hand\n");
	const edited = command("port", "--check", "--offline");
	assert.equal(edited.code, 1);
	assert.match(edited.stderr, /ui\.ts was edited by hand/);

	assert.equal(command("port").code, 0);
	assert.equal(command("port", "--check").code, 0);
});

test("parity runs a case in a child process against the installed runtime", () => {
	// The child is started with --conditions=compiled by the command itself, so
	// the runtime under node_modules resolves to its JavaScript.
	const result = command("parity");
	assert.equal(result.code, 0, result.stderr + result.stdout);
	assert.match(result.stdout, /^case counter: matches the golden/);
	assert.match(
		result.stdout,
		/TOTAL 7 golden \/ 7 rendered frames {2}char rows differing: 0 {2}style cells differing: 0\n/,
	);
	assert.match(result.stdout, /parity: 1 case, all match\n$/);
	assert.equal(result.stderr, "");
});

test("parity exits 1 when the golden differs", () => {
	const { consumer } = packed();
	const parity = join(consumer, "parity");
	mkdirSync(join(parity, "cases"), { recursive: true });
	mkdirSync(join(parity, "golden"));
	for (const kind of ["cases", "golden"]) {
		const text = readFileSync(
			join(FIXTURE, "parity", kind, "counter.json"),
			"utf8",
		);
		writeFileSync(
			join(parity, kind, "counter.json"),
			kind === "golden" ? text.replace("Alpha", "Alpho") : text,
		);
	}
	writeManifest(consumer, fixtureManifest({ parity: "parity" }));
	try {
		const result = command("parity");
		assert.equal(result.code, 1);
		assert.match(result.stdout, /case counter: DIFFERS from the golden/);
		assert.match(
			result.stdout,
			/char rows differing: 1 {2}style cells differing: 0\n/,
		);
	} finally {
		writeManifest(consumer, fixtureManifest());
	}
});

test("the generated files typecheck against the runtime's real declarations", () => {
	const { consumer } = packed();
	const roots = listTree(join(consumer, OUT)).map((file) =>
		join(consumer, OUT, ...file.split("/")),
	);
	const program = ts.createProgram(roots, {
		allowImportingTsExtensions: true,
		module: ts.ModuleKind.NodeNext,
		moduleResolution: ts.ModuleResolutionKind.NodeNext,
		noEmit: true,
		skipLibCheck: true,
		strict: true,
		target: ts.ScriptTarget.ES2022,
		types: ["node"],
		typeRoots: [join(consumer, "node_modules", "@types")],
	});
	assert.deepEqual(
		ts
			.getPreEmitDiagnostics(program)
			.map(
				(diagnostic) =>
					`${diagnostic.file?.fileName ?? ""} TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`,
			),
		[],
	);
	// The runtime types really came from the unpacked package, not from a stub.
	assert.ok(
		program
			.getSourceFiles()
			.some((file) =>
				file.fileName.includes(
					join("node_modules", RUNTIME, "dist", "theme", "index.d.ts"),
				),
			),
		"expected the runtime's dist declarations to be part of the program",
	);
	assert.ok(dirname(roots[0] ?? "").startsWith(consumer));
});
