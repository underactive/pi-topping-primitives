// The shape of the emit: what JSX becomes, what happens to text and imports,
// and that the result typechecks in a strict NodeNext consumer.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import {
	type ConvertSourceInput,
	cleanJsxText,
	convertSource,
	PRINTER_TYPESCRIPT_VERSION,
} from "../src/port/index.js";
import {
	installedPackage,
	linkWorkspaceRuntime,
	OUT,
	PACKAGE_ROOT,
	readSnapshots,
	tempDir,
} from "./support.js";

/** The mockup tree the specifier tests resolve against. */
const TREE = [
	"theme.ts",
	"ui.tsx",
	"data.ts",
	"dialogs/index.tsx",
	"dialogs/confirm.tsx",
	"topping/index.ts",
	"topping/pi.ts",
	"topping/panel.tsx",
];

function emit(text: string, overrides: Partial<ConvertSourceInput> = {}) {
	const result = convertSource({
		file: "panel.tsx",
		text,
		files: new Set(TREE.filter((file) => file !== "theme.ts")),
		theme: "theme",
		exists: (path) => TREE.includes(path),
		...overrides,
	});
	assert.deepEqual(result.issues, []);
	assert.ok(result.body !== undefined);
	return result.body;
}

/** The body with the added import removed, for a one-statement comparison. */
function body(text: string, overrides: Partial<ConvertSourceInput> = {}) {
	return emit(text, overrides).replace(
		'import { createElement as __h, Fragment as __Fragment } from "react";\n',
		"",
	);
}

// ── JSX ────────────────────────────────────────────────────────────────────

test("a file with JSX gains exactly one import, first", () => {
	const text = emit("export const A = () => <box />;\n");
	assert.equal(
		text,
		'import { createElement as __h, Fragment as __Fragment } from "react";\nexport const A = () => __h("box", null);\n',
	);
});

test("a file without JSX gains no import", () => {
	assert.equal(
		emit("export const a: number = 1;\n", { file: "data.ts" }),
		"export const a: number = 1;\n",
	);
});

test("attributes become one props object, in order, with spreads kept in place", () => {
	assert.equal(
		body(
			'export const A = ({ w, on }: { w: number; on: boolean }) => (\n\t<box width={w} border title="t" {...(on ? { zIndex: 2 } : {})} flexGrow={1} />\n);\n',
		),
		'export const A = ({ w, on }: {\n    w: number;\n    on: boolean;\n}) => __h("box", { width: w, border: true, title: "t", ...(on ? { zIndex: 2 } : {}), flexGrow: 1 });\n',
	);
});

test("fragments become __Fragment with null props", () => {
	assert.equal(
		body(
			"export const A = () => (\n\t<>\n\t\t<box />\n\t\t<box />\n\t</>\n);\n",
		),
		'export const A = () => __h(__Fragment, null, __h("box", null), __h("box", null));\n',
	);
});

test("a component tag stays an identifier and a member tag stays a member", () => {
	assert.equal(
		body(
			"declare const Ui: { Row: (props: { n: number }) => null };\ndeclare const Row: (props: { n: number }) => null;\nexport const A = () => [<Row n={1} />, <Ui.Row n={2} />];\n",
		),
		"declare const Ui: {\n    Row: (props: {\n        n: number;\n    }) => null;\n};\ndeclare const Row: (props: {\n    n: number;\n}) => null;\nexport const A = () => [__h(Row, { n: 1 }), __h(Ui.Row, { n: 2 })];\n",
	);
});

test("types, comments and non-ASCII text survive", () => {
	const text = emit(
		[
			"// A leading comment.",
			"export interface Props {",
			"\t/** How wide. */",
			"\twidth: number;",
			"}",
			"/** Draws a rule. */",
			"export const Rule = ({ width }: Props): unknown => (",
			'\t<text fg="#fff">{"─".repeat(width)} ● café</text>',
			");",
			"",
		].join("\n"),
	);
	assert.match(text, /\/\/ A leading comment\./);
	assert.match(text, /\/\*\* How wide\. \*\/\n {4}width: number;/);
	assert.match(text, /\/\*\* Draws a rule\. \*\//);
	assert.match(text, /\(\{ width \}: Props\): unknown =>/);
	assert.match(text, /"─"\.repeat\(width\), " ● café"\)/);
});

test("comments around JSX never produce code that does not parse", () => {
	const text = emit(
		[
			"declare const Panel: (p: { title: string; children?: unknown }) => null;",
			"export const A = (on: boolean) => (",
			"\t// before the element",
			"\t<Panel // after the tag",
			'\t\ttitle="t" // after an attribute',
			"\t>",
			"\t\t{/* a child comment */}",
			"\t\t<box width={/* inline */ 1} // after a prop",
			"\t\t/>",
			"\t\t{on ? <text>a</text> : null /* tail */}",
			"\t</Panel>",
			");",
			"export const B = () => {",
			"\treturn (",
			"\t\t// only a comment",
			"\t\t<box />",
			"\t);",
			"};",
			"",
		].join("\n"),
	);
	// `return` keeps its value on the same line: no comment may split them.
	assert.match(text, /\n {4}return __h\("box", null\);\n/);
	assert.match(text, /__h\("box", \{ width: \/\* inline \*\/ 1 \}\)/);
	const parsed = ts.createSourceFile("out.ts", text, ts.ScriptTarget.Latest);
	assert.equal(
		parsed.statements.length,
		4,
		"the import, the declaration and the two exports",
	);
});

// ── The children rule ──────────────────────────────────────────────────────

test("a component with props and children gets the children entry, last", () => {
	assert.equal(
		body(
			'declare const Panel: (props: { title: string; children: unknown }) => null;\nexport const A = () => (\n\t<Panel title="t">\n\t\t<box />\n\t</Panel>\n);\n',
		)
			.split("\n")
			.at(-2),
		'export const A = () => __h(Panel, { title: "t", children: undefined as never }, __h("box", null));',
	);
});

test("the children entry follows a spread, so the spread cannot shadow it", () => {
	assert.match(
		body(
			"declare const Panel: (props: { children: unknown }) => null;\nexport const A = (p: { children: unknown }) => <Panel {...p}>x</Panel>;\n",
		),
		/__h\(Panel, \{ \.\.\.p, children: undefined as never \}, "x"\)/,
	);
});

test("a component with children and no attributes keeps null props", () => {
	assert.match(
		body(
			"declare const Stack: (props: { children: unknown }) => null;\nexport const A = () => <Stack>x</Stack>;\n",
		),
		/__h\(Stack, null, "x"\)/,
	);
});

test("a component without children gets no children entry", () => {
	const text = body(
		"declare const Row: (props: { n: number }) => null;\nexport const A = () => [\n\t<Row n={1} />,\n\t<Row n={2}></Row>,\n\t<Row n={3}>\n\t</Row>,\n\t<Row n={4}>{/* nothing */}</Row>,\n];\n",
	);
	assert.ok(!text.includes("children"), text);
	assert.match(text, /__h\(Row, \{ n: 3 \}\),\s+__h\(Row, \{ n: 4 \}\)/);
});

test("intrinsics and fragments never get the children entry", () => {
	const text = body(
		'export const A = () => (\n\t<>\n\t\t<box width={1}>\n\t\t\t<text fg="#fff">x</text>\n\t\t</box>\n\t</>\n);\n',
	);
	assert.ok(!text.includes("children"), text);
});

// ── JSX text ───────────────────────────────────────────────────────────────

test("JSX text follows a JSX compiler's whitespace rule", () => {
	const table: readonly (readonly [string, string | undefined])[] = [
		["hello", "hello"],
		[" hello ", " hello "],
		["  two  spaces  ", "  two  spaces  "],
		["\n\t\thello\n\t", "hello"],
		["\n\t\tone\n\t\ttwo\n\t", "one two"],
		["\n\t\tone  \n\n\n  \t two\n", "one two"],
		["one\n   two", "one two"],
		["one \n two ", "one two "],
		[" a\tb ", " a b "],
		["\n\t\t", undefined],
		["\n", undefined],
		[" ", " "],
		["\r\n\t\twindows\r\n\t", "windows"],
	];
	for (const [raw, expected] of table) {
		assert.equal(cleanJsxText(raw), expected, JSON.stringify(raw));
	}
});

test("text, expressions and elements become separate arguments, in order", () => {
	assert.equal(
		body(
			'export const A = ({ n }: { n: number }) => (\n\t<text>\n\t\tcount: {n} of{" "}\n\t\t<text>ten</text> items\n\t</text>\n);\n',
		)
			.split("\n")
			.at(-2),
		'}) => __h("text", null, "count: ", n, " of", " ", __h("text", null, "ten"), " items");',
	);
});

test("quotes and backslashes in text and attributes are escaped, not interpreted", () => {
	assert.match(
		body('export const A = () => <text fg="a\\nb">say "hi" \\ bye</text>;\n'),
		/__h\("text", \{ fg: "a\\\\nb" \}, "say \\"hi\\" \\\\ bye"\)/,
	);
});

// ── Specifiers ─────────────────────────────────────────────────────────────

/** Convert one import of `specifier` and return the specifier that comes out. */
function specifier(
	from: string,
	written: string,
	name = "x",
): string | undefined {
	const text = emit(
		`import { ${name} } from "${written}";\nexport const a = ${name};\n`,
		{
			file: from,
		},
	);
	return /from "([^"]+)";/.exec(text)?.[1];
}

test("a relative import gets .ts appended", () => {
	assert.equal(specifier("panel.tsx", "./data"), "./data.ts");
	assert.equal(specifier("panel.tsx", "./ui"), "./ui.ts");
	assert.equal(specifier("topping/panel.tsx", "../ui"), "../ui.ts");
	assert.equal(specifier("topping/panel.tsx", "./pi"), "./pi.ts");
});

test("a directory import names its index.ts", () => {
	assert.equal(specifier("panel.tsx", "./topping"), "./topping/index.ts");
	assert.equal(specifier("panel.tsx", "./dialogs"), "./dialogs/index.ts");
	assert.equal(specifier("panel.tsx", "./dialogs/"), "./dialogs/index.ts");
	assert.equal(specifier("topping/panel.tsx", "."), "./index.ts");
	assert.equal(specifier("topping/pi.ts", "./"), "./index.ts");
});

test("a file wins over a directory of the same name", () => {
	const text = emit('import { x } from "./ui";\nexport const a = x;\n', {
		files: new Set(["ui.tsx", "ui/index.ts"]),
		exists: (path) => ["ui.tsx", "ui/index.ts"].includes(path),
	});
	assert.match(text, /from "\.\/ui\.ts";/);
});

test("an explicit extension is normalised to .ts", () => {
	assert.equal(specifier("panel.tsx", "./ui.tsx"), "./ui.ts");
	assert.equal(specifier("panel.tsx", "./data.ts"), "./data.ts");
	assert.equal(specifier("panel.tsx", "./data.js"), "./data.ts");
	assert.equal(specifier("panel.tsx", "./ui.js"), "./ui.ts");
	assert.equal(specifier("panel.tsx", "./ui.jsx"), "./ui.ts");
});

test("the theme module is redirected from any depth and in any spelling", () => {
	const runtime = "@underactive/pi-topping-opentui/theme";
	assert.equal(specifier("panel.tsx", "./theme", "theme"), runtime);
	assert.equal(specifier("panel.tsx", "./theme.ts", "theme"), runtime);
	assert.equal(specifier("topping/panel.tsx", "../theme", "theme"), runtime);
	assert.equal(
		specifier("dialogs/confirm.tsx", "../dialogs/../theme", "theme"),
		runtime,
	);
});

test("OpenTUI modules are redirected to the runtime package and react is left alone", () => {
	const text = emit(
		'import { type CliRenderer, TextAttributes } from "@opentui/core";\nimport { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/react";\nimport { useState } from "react";\nexport const a = [TextAttributes, useKeyboard, useRenderer, useTerminalDimensions, useState];\nexport type R = CliRenderer;\n',
	);
	assert.deepEqual(
		[...text.matchAll(/from "([^"]+)";/g)].map((match) => match[1]),
		[
			"@underactive/pi-topping-opentui/core",
			"@underactive/pi-topping-opentui/react",
			"react",
		],
	);
});

test("re-exports and import types are rewritten like imports", () => {
	const text = emit(
		'export { fit } from "./ui";\nexport * from "./data";\nexport * as topping from "./topping";\nexport type Seg = import("./ui").Seg;\nexport { useKeyboard } from "@opentui/react";\n',
		{ file: "barrel.ts" },
	);
	assert.equal(
		text,
		'export { fit } from "./ui.ts";\nexport * from "./data.ts";\nexport * as topping from "./topping/index.ts";\nexport type Seg = import("./ui.ts").Seg;\nexport { useKeyboard } from "@underactive/pi-topping-opentui/react";\n',
	);
});

// ── Imports a type stripper cannot elide ───────────────────────────────────

test("a named import used only as a type is marked type", () => {
	assert.equal(
		emit(
			'import { ReactNode, useRef } from "react";\nexport const a = (node: ReactNode) => useRef(node);\n',
			{ file: "data.ts" },
		),
		'import { type ReactNode, useRef } from "react";\nexport const a = (node: ReactNode) => useRef(node);\n',
	);
});

test("an import with nothing left at run time becomes import type", () => {
	assert.equal(
		emit(
			'import { type Seg, Row } from "./ui";\nexport type Both = Seg | Row | typeof Row;\n',
			{ file: "data.ts" },
		),
		'import type { Seg, Row } from "./ui.ts";\nexport type Both = Seg | Row | typeof Row;\n',
	);
});

test("an import used as a value anywhere is left as written", () => {
	const text = [
		'import { Base, Mixin, helper, tag, Row, make } from "./ui";',
		"export class A extends Base {}",
		"export class B extends Mixin<string> {}",
		"export const c = helper<string>;",
		"export const d = tag`x`;",
		"export const e = <Row />;",
		"export const f = { make };",
		"",
	].join("\n");
	assert.match(
		emit(text),
		/import \{ Base, Mixin, helper, tag, Row, make \} from "\.\/ui\.ts";/,
	);
});

test("implements and interface extends are type positions", () => {
	assert.match(
		emit(
			'import { Shape, Named, keep } from "./ui";\nexport interface A extends Named {}\nexport class B implements Shape {}\nexport const c = keep;\n',
			{ file: "data.ts" },
		),
		/import \{ type Shape, type Named, keep \} from "\.\/ui\.ts";/,
	);
});

// ── The emit typechecks ────────────────────────────────────────────────────

/** A strict NodeNext consumer, the options pi-topping's own tsconfig sets. */
function typecheck(
	consumer: string,
	files: ReadonlyMap<string, string>,
	realCore = false,
): string[] {
	const roots: string[] = realCore
		? []
		: [join(PACKAGE_ROOT, "tests", "fixtures", "runtime-stub.d.ts")];
	for (const [path, text] of files) {
		const target = join(consumer, OUT, ...path.split("/"));
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, text);
		roots.push(target);
	}
	const program = ts.createProgram(roots, {
		allowImportingTsExtensions: true,
		module: ts.ModuleKind.NodeNext,
		moduleResolution: ts.ModuleResolutionKind.NodeNext,
		noEmit: true,
		...(realCore
			? {
					paths: {
						"@underactive/pi-topping-opentui/core": [
							join(PACKAGE_ROOT, "../opentui/src/core/index.ts"),
						],
					},
				}
			: {}),
		skipLibCheck: true,
		strict: true,
		target: ts.ScriptTarget.ES2022,
		types: ["node"],
		typeRoots: [installedPackage("@types")],
	});
	return ts
		.getPreEmitDiagnostics(program)
		.map(
			(diagnostic) =>
				`TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`,
		);
}

test("mouse props and the type-only event import convert and typecheck against the real runtime", (t) => {
	const text = emit(
		[
			'import type { MouseEvent } from "@opentui/core";',
			"const press = (event: MouseEvent) => {",
			"  if (event.button === 0) event.stopPropagation();",
			"  return event.x - (event.currentTarget?.x ?? 0);",
			"};",
			"const scroll = (event: MouseEvent) => event.scroll?.direction;",
			"export const A = () => <box onMouseDown={press} onMouseScroll={scroll}><text onMouseDown={press} onMouseScroll={scroll}>x</text></box>;",
			"",
		].join("\n"),
	);
	assert.match(
		text,
		/import type \{ MouseEvent \} from "@underactive\/pi-topping-opentui\/core"/,
	);
	assert.match(
		text,
		/__h\("box", \{ onMouseDown: press, onMouseScroll: scroll \}/,
	);
	assert.match(
		text,
		/__h\("text", \{ onMouseDown: press, onMouseScroll: scroll \}/,
	);
	const consumer = tempDir(t, "mouse-typecheck");
	linkWorkspaceRuntime(consumer);
	assert.deepEqual(
		typecheck(consumer, new Map([["panel.ts", text]]), true),
		[],
	);
});

test("the generated fixture typechecks in a strict NodeNext consumer", (t) => {
	const consumer = tempDir(t, "typecheck");
	linkWorkspaceRuntime(consumer);
	assert.deepEqual(typecheck(consumer, readSnapshots()), []);
});

test("without the children entry the same code does not typecheck", (t) => {
	// The control for the rule above: this is the error it exists to prevent.
	const consumer = tempDir(t, "typecheck-control");
	linkWorkspaceRuntime(consumer);
	const stripped = new Map(
		[...readSnapshots()].map(([path, text]) => [
			path,
			text.replaceAll(", children: undefined as never }", " }"),
		]),
	);
	const errors = typecheck(consumer, stripped);
	assert.ok(errors.length > 0, "expected the missing-children error");
	assert.ok(
		errors.every((error) => error.startsWith("TS2769 ")),
		errors.join("\n"),
	);
	assert.match(errors.join("\n"), /Property 'children' is missing/);
});

test("the printer is the pinned TypeScript", () => {
	// A different printer is a different converter: every snapshot would move.
	assert.equal(ts.version, PRINTER_TYPESCRIPT_VERSION);
});
