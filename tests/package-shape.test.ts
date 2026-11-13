// Package-shape guard: section 3 (packaging recipe) and the "library, not an
// extension" rule from section 1 of HANDOFF_PRIMITIVES.md, asserted against every
// workspace manifest. The assertions are the same for every package; what a
// package is allowed to differ in (exports, dependencies, peers, files, scripts,
// bin, the README's first line) is written out per package in the contract table
// below, so a new package gets a row of its own instead of an exception inside a
// shared rule. Each assertion names the file and the field so a future edit that
// breaks the recipe reads as a fix list rather than a diff.
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

interface PackageContract {
	/** Package directory relative to the repo root; also the `repository.directory` value. */
	readonly directory: string;
	/** Every subpath this package may export, in the order it must appear. */
	readonly planned: readonly string[];
	/**
	 * Exactly the runtime `dependencies`, each pinned to one exact version. An empty table
	 * means the field must be absent or `{}`. `LOCKSTEP` stands for the workspace's own
	 * release version.
	 */
	readonly dependencies: Readonly<Record<string, string>>;
	/** Exactly the `peerDependencies`; each must be `"*"`. */
	readonly peers: readonly string[];
	/** Exactly the `files` array, in order. */
	readonly files: readonly string[];
	/** Scripts that must exist. Their shape is checked the same way for every package. */
	readonly scripts: readonly string[];
	/** Exactly the `bin` map, or `undefined` for a package that must not have one. */
	readonly bin: Readonly<Record<string, string>> | undefined;
	/** The README's first content line. */
	readonly readme: string;
}

interface Manifest {
	name?: string;
	version?: string;
	type?: string;
	license?: string;
	engines?: { node?: string };
	publishConfig?: { access?: string };
	repository?: { directory?: string };
	keywords?: readonly string[];
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	files?: readonly string[];
	bin?: Record<string, string>;
	exports?: Record<string, Record<string, string>>;
	scripts?: Record<string, string>;
}

/** Peers as `"*"`: the recipe's floor is the consumer's pi, not a pinned copy. */
const PI_PEERS = [
	"@earendil-works/pi-ai",
	"@earendil-works/pi-coding-agent",
	"@earendil-works/pi-tui",
];

/** The one pi version the packages are tested against, pinned exactly in devDependencies. */
const PI_PIN = "1.5.2";

/** Exactly what ships: source for pi's loader, dist for tests, and the docs. */
const FILES = [
	"src/**/*.ts",
	"!src/**/*.test.ts",
	"dist/**",
	"README.md",
	"LICENSE",
	"CHANGELOG.md",
	"THIRD_PARTY_NOTICES.md",
];

const SCRIPTS = [
	"build",
	"build:watch",
	"typecheck",
	"typecheck:exports",
	"test:src",
	"test:exports",
	"test",
	"prepack",
	"prepublishOnly",
];

/** Section 1's rule, as the first thing a reader of a package README meets. */
const LIBRARY_CLAIM = "A library, not an extension.";

/**
 * In a `dependencies` contract: a sibling package, pinned to the version this workspace is
 * released at. The value moves with every release and `npm version --workspaces` does not
 * rewrite it, so it has a test of its own at the end of this file.
 */
const LOCKSTEP = "<the lockstep version>";

const PRIMITIVES: PackageContract = {
	directory: "packages/primitives",
	planned: [
		"./contracts",
		"./settings",
		"./activity",
		"./activity-tui",
		"./menu",
		"./models",
		"./classifier",
		"./color",
		"./text",
		"./glyphs",
		"./process",
		"./env",
		"./abort",
	],
	dependencies: {},
	peers: PI_PEERS,
	files: FILES,
	scripts: SCRIPTS,
	bin: undefined,
	readme: LIBRARY_CLAIM,
};

const TEST_UTILS: PackageContract = {
	directory: "packages/test-utils",
	planned: [
		"./theme",
		"./keys",
		"./ansi",
		"./fake-pi",
		"./fake-ctx",
		"./fake-tui",
		"./sandbox",
		"./fixtures/messages",
		"./fixtures/models",
		"./git",
		"./wait",
		"./ship-manifest",
	],
	dependencies: {},
	peers: PI_PEERS,
	files: FILES,
	scripts: SCRIPTS,
	bin: undefined,
	readme: LIBRARY_CLAIM,
};

const OPENTUI: PackageContract = {
	directory: "packages/opentui",
	planned: ["./react", "./core", "./host", "./theme"],
	// The one package that ships third-party code to users. Exact pins: converted components
	// import `react` themselves and must get the copy this package renders with, and the
	// renderer's golden frames were matched with these three versions.
	dependencies: {
		react: "19.3.1",
		"react-reconciler": "0.33.0",
		"yoga-layout": "3.2.1",
	},
	peers: PI_PEERS,
	files: FILES,
	scripts: SCRIPTS,
	bin: undefined,
	readme: LIBRARY_CLAIM,
};

const OPENTUI_TOOLS: PackageContract = {
	directory: "packages/opentui-tools",
	planned: ["./port", "./parity"],
	// `typescript` is a dependency and not a devDependency: its printer writes every generated
	// file, so its version is part of the converter's output.
	dependencies: {
		"@underactive/pi-topping-opentui": LOCKSTEP,
		typescript: "5.9.3",
	},
	peers: PI_PEERS,
	// The shared list plus the launcher, which is committed JavaScript and not build output.
	files: [
		"src/**/*.ts",
		"!src/**/*.test.ts",
		"dist/**",
		"bin/pi-topping-opentui.js",
		"README.md",
		"LICENSE",
		"CHANGELOG.md",
		"THIRD_PARTY_NOTICES.md",
	],
	scripts: SCRIPTS,
	bin: { "pi-topping-opentui": "./bin/pi-topping-opentui.js" },
	readme: LIBRARY_CLAIM,
};

/** In root `workspaces` order, which is the order `--workspaces` builds and tests in. */
const PACKAGES = [PRIMITIVES, TEST_UTILS, OPENTUI, OPENTUI_TOOLS];

function packageRoot(pkg: PackageContract): string {
	return join(REPO_ROOT, pkg.directory);
}

function readManifest(pkg: PackageContract): Manifest {
	return JSON.parse(
		readFileSync(join(packageRoot(pkg), "package.json"), "utf8"),
	) as Manifest;
}

/**
 * The first line that is neither blank nor an ATX heading. The title line above
 * it is allowed, because an H1 is a heading and does not count as content.
 */
function firstContentLine(markdown: string): string | undefined {
	for (const line of markdown.split("\n")) {
		const trimmed = line.trim();
		if (trimmed === "") continue;
		if (/^#{1,6}(\s|$)/.test(trimmed)) continue;
		return trimmed;
	}
	return undefined;
}

/**
 * Actual export keys must appear in the planned order. A subpath may be dropped
 * in a later phase, so this is a subsequence check and not an equality check.
 */
function assertPlannedOrder(
	actual: readonly string[],
	planned: readonly string[],
	where: string,
): void {
	let cursor = 0;
	for (const key of actual) {
		const position = planned.indexOf(key, cursor);
		assert.notEqual(
			position,
			-1,
			`${where}: exports["${key}"] is out of order; it must come after ${planned[cursor - 1] ?? "the start of the planned list"}`,
		);
		cursor = position + 1;
	}
}

test("the contract table covers the root workspaces, in build order", () => {
	const root = JSON.parse(
		readFileSync(join(REPO_ROOT, "package.json"), "utf8"),
	) as { workspaces?: readonly string[] };
	const directories = PACKAGES.map((pkg) => pkg.directory);

	// A workspace without a row here is checked by nothing in this file. The order matters
	// too: `--workspaces` runs in it, and packages/opentui-tools tests against the built
	// packages/opentui.
	assert.deepEqual(
		root.workspaces,
		directories,
		`package.json: "workspaces" must be exactly ${JSON.stringify(directories)}, in that order; a new package needs a row in the contract table of tests/package-shape.test.ts`,
	);
});

for (const pkg of PACKAGES) {
	const where = `${pkg.directory}/package.json`;

	test(`${where}: identity and metadata`, () => {
		const manifest = readManifest(pkg);

		assert.equal(manifest.type, "module", `${where}: "type" must be "module"`);
		assert.equal(manifest.license, "MIT", `${where}: "license" must be "MIT"`);
		assert.equal(
			manifest.engines?.node,
			">=22.19.0",
			`${where}: "engines.node" must be ">=22.19.0"`,
		);
		assert.equal(
			manifest.publishConfig?.access,
			"public",
			`${where}: "publishConfig.access" must be "public"`,
		);
		assert.equal(
			manifest.repository?.directory,
			pkg.directory,
			`${where}: "repository.directory" must be "${pkg.directory}"`,
		);

		// A `pi` field would make pi load the package as an extension.
		assert.equal(
			Object.hasOwn(manifest, "pi"),
			false,
			`${where}: a "pi" field would make pi load this library as an extension`,
		);
		const keywords = manifest.keywords ?? [];
		for (const banned of ["pi-package", "pi-extension"]) {
			assert.equal(
				keywords.includes(banned),
				false,
				`${where}: the keyword "${banned}" would make pi load this library as an extension`,
			);
		}
	});

	test(`${where}: dependencies`, () => {
		const manifest = readManifest(pkg);
		const expected = Object.keys(pkg.dependencies);

		if (expected.length === 0) {
			// Zero runtime dependencies. The pi packages are peers, not dependencies.
			if (Object.hasOwn(manifest, "dependencies")) {
				assert.deepEqual(
					manifest.dependencies,
					{},
					`${where}: "dependencies" must be absent or empty`,
				);
			}
			return;
		}

		const actual = manifest.dependencies ?? {};
		assert.deepEqual(
			Object.keys(actual).sort(),
			[...expected].sort(),
			`${where}: "dependencies" must name exactly ${expected.join(", ")}; anything else ships to every user of this package, and the pi packages are peers`,
		);
		for (const name of expected) {
			const pin = pkg.dependencies[name];
			// Checked against the sibling's real version by the lockstep test below.
			if (pin === LOCKSTEP) continue;
			assert.equal(
				actual[name],
				pin,
				`${where}: "dependencies.${name}" must be exactly "${pin}", one exact version and not a range`,
			);
		}
	});

	test(`${where}: peerDependencies`, () => {
		const manifest = readManifest(pkg);
		const peers = manifest.peerDependencies ?? {};

		assert.deepEqual(
			Object.keys(peers).sort(),
			[...pkg.peers].sort(),
			`${where}: "peerDependencies" must name exactly ${pkg.peers.join(", ")}`,
		);
		for (const name of pkg.peers) {
			assert.equal(
				peers[name],
				"*",
				`${where}: "peerDependencies.${name}" must be "*"`,
			);
		}
	});

	test(`${where}: exports map`, () => {
		const manifest = readManifest(pkg);
		const exported = manifest.exports ?? {};

		// No root export: subpaths keep a contracts-only consumer from transpiling
		// menu or picker code.
		assert.equal(
			Object.hasOwn(exported, "."),
			false,
			`${where}: there must be no "." export; the package exports subpaths only`,
		);

		const actual = Object.keys(exported);
		for (const key of actual) {
			assert.ok(
				pkg.planned.includes(key),
				`${where}: exports["${key}"] is not one of the planned subpaths`,
			);
		}
		assertPlannedOrder(actual, pkg.planned, where);

		for (const key of actual) {
			const entry = exported[key] ?? {};
			const name = key.replace(/^\.\//, "");

			assert.deepEqual(
				Object.keys(entry),
				["types", "compiled", "default"],
				`${where}: exports["${key}"] must list exactly types, compiled and default, in that order`,
			);
			assert.equal(
				entry.types,
				`./dist/${name}/index.d.ts`,
				`${where}: exports["${key}"].types`,
			);
			assert.equal(
				entry.compiled,
				`./dist/${name}/index.js`,
				`${where}: exports["${key}"].compiled`,
			);
			assert.equal(
				entry.default,
				`./src/${name}/index.ts`,
				`${where}: exports["${key}"].default must be the TypeScript source, never compiled JavaScript`,
			);

			const source = join(packageRoot(pkg), entry.default ?? "");
			assert.equal(
				existsSync(source),
				true,
				`${where}: exports["${key}"].default points at a missing file: ${source}`,
			);
		}
	});

	test(`${where}: files and scripts`, () => {
		const manifest = readManifest(pkg);

		assert.deepEqual(
			manifest.files,
			pkg.files,
			`${where}: "files" must be exactly ${JSON.stringify(pkg.files)}`,
		);

		const scripts = manifest.scripts ?? {};
		for (const name of pkg.scripts) {
			assert.equal(
				typeof scripts[name],
				"string",
				`${where}: the "${name}" script is missing`,
			);
		}
		assert.match(
			scripts["test:exports"] ?? "",
			/-C compiled/,
			`${where}: "test:exports" must select the compiled condition with "-C compiled"`,
		);
		assert.equal(
			(scripts["test:exports"] ?? "").includes("--import"),
			false,
			`${where}: "test:exports" must not load the resolve hook; a plain consumer has none`,
		);
		assert.match(
			scripts["test:src"] ?? "",
			/--import/,
			`${where}: "test:src" must load the resolve hook with "--import"`,
		);
		assert.match(
			scripts["test:src"] ?? "",
			/\.\.\/\.\.\/tools\/ts-resolve\.ts/,
			`${where}: "test:src" must point at "../../tools/ts-resolve.ts"`,
		);
		// The release guard is wired per package; a package that drops it publishes unchecked.
		assert.match(
			scripts.prepublishOnly ?? "",
			/node \.\.\/\.\.\/scripts\/check-release\.ts \./,
			`${where}: "prepublishOnly" must run "node ../../scripts/check-release.ts ."`,
		);
	});

	test(`${where}: bin`, () => {
		const manifest = readManifest(pkg);

		if (pkg.bin === undefined) {
			assert.equal(
				Object.hasOwn(manifest, "bin"),
				false,
				`${where}: this package has no "bin" in its contract; give it one in tests/package-shape.test.ts before adding the field`,
			);
			return;
		}

		assert.deepEqual(
			manifest.bin,
			pkg.bin,
			`${where}: "bin" must be exactly ${JSON.stringify(pkg.bin)}`,
		);

		for (const [command, target] of Object.entries(pkg.bin)) {
			const path = target.replace(/^\.\//, "");
			const launcher = `${pkg.directory}/${path}`;

			// Node refuses to strip types from a file under node_modules, so a TypeScript
			// bin works through a workspace symlink and fails once the package is installed.
			assert.match(
				path,
				/\.js$/,
				`${where}: "bin.${command}" must be a .js file; Node cannot run TypeScript from node_modules`,
			);
			// npm links a bin only if its file exists when the package is installed, and
			// dist/ does not exist on a fresh clone.
			assert.equal(
				path.startsWith("dist/"),
				false,
				`${where}: "bin.${command}" must be a committed file, not build output under dist/`,
			);
			assert.equal(
				pkg.files.includes(path),
				true,
				`${where}: "files" must list "${path}", the target of "bin.${command}"`,
			);

			const file = join(packageRoot(pkg), path);
			assert.equal(
				existsSync(file),
				true,
				`${where}: "bin.${command}" points at a missing file: ${file}`,
			);
			assert.equal(
				readFileSync(file, "utf8").startsWith("#!/usr/bin/env node\n"),
				true,
				`${launcher}: the first line must be "#!/usr/bin/env node"`,
			);
			// Windows has no executable bit to lose.
			if (process.platform !== "win32") {
				assert.notEqual(
					statSync(file).mode & 0o111,
					0,
					`${launcher}: the executable bit is gone; run "chmod +x ${launcher}" and commit the mode change`,
				);
			}
		}
	});

	test(`${where}: shipped docs and the library claim`, () => {
		const root = packageRoot(pkg);

		for (const name of ["LICENSE", "CHANGELOG.md", "THIRD_PARTY_NOTICES.md"]) {
			assert.equal(
				existsSync(join(root, name)),
				true,
				`${where}: "${name}" is in "files" but missing from ${pkg.directory}/`,
			);
		}

		const readme = readFileSync(join(root, "README.md"), "utf8");
		assert.equal(
			firstContentLine(readme),
			pkg.readme,
			`${where}: the README's first content line must read "${pkg.readme}"`,
		);
	});
}

test("every package is released in lockstep", () => {
	const version = readManifest(PRIMITIVES).version;

	for (const pkg of PACKAGES) {
		if (pkg === PRIMITIVES) continue;
		assert.equal(
			readManifest(pkg).version,
			version,
			`${PRIMITIVES.directory}/package.json and ${pkg.directory}/package.json must carry the same version`,
		);
	}
});

test("a dependency on a sibling package is the exact lockstep version", () => {
	const siblings = new Map(
		PACKAGES.map((pkg) => {
			const manifest = readManifest(pkg);
			return [manifest.name ?? "", { pkg, version: manifest.version }];
		}),
	);

	for (const pkg of PACKAGES) {
		const where = `${pkg.directory}/package.json`;
		const dependencies = readManifest(pkg).dependencies ?? {};

		for (const [name, pin] of Object.entries(pkg.dependencies)) {
			if (pin !== LOCKSTEP) continue;
			const sibling = siblings.get(name);
			assert.ok(
				sibling,
				`${where}: the contract pins "${name}" to the lockstep version, but no workspace package has that name`,
			);
			// A range, or the previous release's version, would pair this package with a
			// sibling it was never tested against. `npm version --workspaces` leaves this
			// field alone, so it is edited by hand on every release.
			assert.equal(
				dependencies[name],
				sibling.version,
				`${where}: "dependencies.${name}" must be exactly "${sibling.version}", the version in ${sibling.pkg.directory}/package.json, with no range`,
			);
		}
	}
});

test("every package pins the same pi devDependency versions", () => {
	const primitives = readManifest(PRIMITIVES).devDependencies ?? {};

	for (const name of PI_PEERS) {
		for (const pkg of PACKAGES) {
			const pins = readManifest(pkg).devDependencies ?? {};
			assert.equal(
				typeof pins[name],
				"string",
				`${pkg.directory}/package.json: "devDependencies.${name}" is required so the peer is exercised`,
			);
			assert.equal(
				pins[name],
				primitives[name],
				`"devDependencies.${name}" must be the same exact version in every package; ${pkg.directory}/package.json differs from ${PRIMITIVES.directory}/package.json`,
			);
		}
		assert.equal(
			primitives[name],
			PI_PIN,
			`"devDependencies.${name}" must be pinned to ${PI_PIN}, the version the packages are tested against`,
		);
	}
});
