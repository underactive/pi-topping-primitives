// The whitelist. Every construct the converter refuses is named here with the
// `file:line` it must be reported at, because a rejection nobody can locate is
// as bad as a silent guess.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type ConvertSourceInput,
	convertSource,
	formatIssue,
} from "../src/port/index.js";

/** Files the pretend mockup tree holds, next to the one being converted. */
const TREE = ["theme.ts", "ui.tsx", "data.ts", "unlisted.ts", "entry.tsx"];

function reject(
	text: string,
	overrides: Partial<ConvertSourceInput> = {},
): string[] {
	const file = overrides.file ?? "panel.tsx";
	const result = convertSource({
		file,
		text,
		files: new Set(["ui.tsx", "data.ts", "entry.tsx", file]),
		theme: "theme",
		exists: (path) => TREE.includes(path) || path === file,
		...overrides,
	});
	assert.equal(result.body, undefined, "a rejected file has no body");
	return result.issues.map(formatIssue);
}

/** One construct, the line it sits on, and the message it must produce. */
const CASES: readonly (readonly [
	name: string,
	text: string,
	expected: string,
	overrides?: Partial<ConvertSourceInput>,
])[] = [
	[
		"an intrinsic the runtime cannot draw",
		"export const A = () => (\n\t<box>\n\t\t<input />\n\t</box>\n);\n",
		"panel.tsx:3 unsupported intrinsic <input>",
	],
	[
		"a hyphenated tag is an intrinsic too",
		"export const A = () => <my-box />;\n",
		"panel.tsx:1 unsupported intrinsic <my-box>",
	],
	[
		"a box prop outside the whitelist",
		"export const A = () => (\n\t<box\n\t\twidth={1}\n\t\tonMouseUp={() => {}}\n\t/>\n);\n",
		'panel.tsx:4 unsupported <box> prop "onMouseUp"',
	],
	[
		"a text prop outside the whitelist",
		'export const A = () => <text content="x" />;\n',
		'panel.tsx:1 unsupported <text> prop "content"',
	],
	[
		"a box prop that only text has",
		'export const A = () => <box fg="#fff" />;\n',
		'panel.tsx:1 unsupported <box> prop "fg"',
	],
	[
		"an unsupported prop inside a conditional spread",
		"export const A = ({ on }: { on: boolean }) => (\n\t<box {...(on ? { gap: 1 } : {})} />\n);\n",
		'panel.tsx:2 unsupported <box> prop "gap"',
	],
	[
		"an unsupported mouse event inside a checked spread",
		"export const A = () => (\n\t<text {...{ onClick: () => {} }} />\n);\n",
		'panel.tsx:2 unsupported <text> prop "onClick"',
	],
	[
		"a spread on an intrinsic that cannot be checked",
		"export const A = (props: object) => <box {...props} />;\n",
		"panel.tsx:1 a spread on <box> must be an object literal, or a conditional between object literals, so its props can be checked",
	],
	[
		"a name @opentui/react does not offer here",
		'import { useKeyboard, useTimeline } from "@opentui/react";\nexport const a = [useKeyboard, useTimeline];\n',
		'panel.tsx:1 unsupported import "useTimeline" from @opentui/react',
	],
	[
		"a name @opentui/core does not offer here",
		'import { TextAttributes } from "@opentui/core";\nimport { RGBA } from "@opentui/core";\nexport const a = [TextAttributes, RGBA];\n',
		'panel.tsx:2 unsupported import "RGBA" from @opentui/core',
	],
	[
		"MouseEvent used as a runtime value",
		'import { MouseEvent as Event } from "@opentui/core";\nexport const make = () => new Event(null, {});\n',
		'panel.tsx:1 "MouseEvent" is supported as a type only',
	],
	[
		"a value re-export of MouseEvent",
		'export { MouseEvent } from "@opentui/core";\n',
		'panel.tsx:1 "MouseEvent" is supported as a type only',
	],
	[
		"a namespace import of an OpenTUI module",
		'import * as core from "@opentui/core";\nexport const a = core;\n',
		"panel.tsx:1 only named imports are supported from @opentui/core",
	],
	[
		"a re-export of everything from an OpenTUI module",
		'export * from "@opentui/react";\n',
		"panel.tsx:1 only named imports are supported from @opentui/react",
	],
	[
		"another @opentui module",
		'\n\nimport { x } from "@opentui/solid";\nexport const a = x;\n',
		'panel.tsx:3 unsupported module "@opentui/solid"',
	],
	[
		"a package that is not react",
		'import chalk from "chalk";\nexport const a = chalk;\n',
		'panel.tsx:1 unsupported module "chalk": a mockup may import react, @opentui/react, @opentui/core and files listed in the manifest',
	],
	[
		"a Node builtin",
		'import { readFileSync } from "node:fs";\nexport const a = readFileSync;\n',
		'panel.tsx:1 unsupported module "node:fs": a mockup may import react, @opentui/react, @opentui/core and files listed in the manifest',
	],
	[
		"an HTML entity in JSX text, on the line it is written",
		"export const A = () => (\n\t<text>\n\t\tfish\n\t\t&amp; chips\n\t</text>\n);\n",
		'panel.tsx:4 HTML entity in JSX text is not supported; write {"…"} with the character itself',
	],
	[
		"a numeric entity in JSX text",
		"export const A = () => <text>&#8594;</text>;\n",
		'panel.tsx:1 HTML entity in JSX text is not supported; write {"…"} with the character itself',
	],
	[
		"an HTML entity in a JSX string attribute",
		'export const A = () => <box title="a&nbsp;b" />;\n',
		'panel.tsx:1 HTML entity in a JSX string attribute is not supported; write {"…"} with the character itself',
	],
	[
		"createCliRenderer outside the manifest's entries",
		'import { createCliRenderer } from "@opentui/core";\nexport const a = createCliRenderer;\n',
		'panel.tsx:1 "createCliRenderer" may only be imported by a file listed in the manifest\'s "entries"',
	],
	[
		"createRoot outside the manifest's entries",
		'import { useKeyboard } from "@opentui/react";\nimport { createRoot } from "@opentui/react";\nexport const a = [useKeyboard, createRoot];\n',
		'panel.tsx:2 "createRoot" may only be imported by a file listed in the manifest\'s "entries"',
	],
	[
		"a relative import of a file the manifest does not list",
		'import { x } from "./unlisted";\nexport const a = x;\n',
		'panel.tsx:1 import "./unlisted" resolves to unlisted.ts, which is not in the manifest\'s "files"',
	],
	[
		"a relative import that resolves to nothing",
		'import { x } from "./missing";\nexport const a = x;\n',
		'panel.tsx:1 import "./missing" does not resolve to a .ts or .tsx file in the mockup source',
	],
	[
		"a relative import that leaves the source directory",
		'import { x } from "../outside";\nexport const a = x;\n',
		'panel.tsx:1 import "../outside" leaves the mockup source directory',
	],
	[
		"a name the runtime theme does not have",
		'import { theme, palette } from "./theme";\nexport const a = [theme, palette];\n',
		'panel.tsx:1 unsupported import "palette" from the theme module',
	],
	[
		"a dynamic import",
		'export const load = () =>\n\timport("./ui");\n',
		"panel.tsx:2 dynamic import() is not supported; use an import statement",
	],
	[
		"an enum",
		"export const a = 1;\nexport enum Tone {\n\tOn,\n}\n",
		"data.ts:2 enum is not erasable syntax; use a const object or a union type",
		{ file: "data.ts" },
	],
	[
		"a namespace",
		"export namespace Shapes {\n\texport const a = 1;\n}\n",
		"data.ts:1 namespace is not erasable syntax",
		{ file: "data.ts" },
	],
	[
		"a parameter property",
		"export class Box {\n\tconstructor(\n\t\tprivate readonly size: number,\n\t) {}\n}\n",
		"data.ts:3 parameter properties are not erasable syntax; declare the field and assign it",
		{ file: "data.ts" },
	],
	[
		"import =",
		'import fs = require("fs");\nexport const a = fs;\n',
		'data.ts:1 "import =" is not erasable syntax; use an import statement',
		{ file: "data.ts" },
	],
	[
		"export =",
		"const a = 1;\nexport = a;\n",
		'data.ts:2 "export =" is not erasable syntax; use an export statement',
		{ file: "data.ts" },
	],
	[
		"an angle-bracket cast",
		"declare const raw: unknown;\nexport const a = <string>raw;\n",
		'data.ts:2 "<T>value" is not erasable syntax; write "value as T"',
		{ file: "data.ts" },
	],
	[
		"a decorator",
		"declare const log: ClassDecorator;\n@log\nexport class Box {}\n",
		"data.ts:2 decorators are not supported",
		{ file: "data.ts" },
	],
	[
		"an identifier the emit reserves",
		"export const a = 1;\nconst __h = 2;\nexport const b = __h;\n",
		'data.ts:2 "__h" is reserved for the generated code; rename it',
		{ file: "data.ts" },
	],
	[
		"spread children",
		"export const A = ({ rows }: { rows: string[] }) => <box>{...rows}</box>;\n",
		"panel.tsx:1 spread children are not supported",
	],
	[
		"type arguments on a JSX element",
		"declare function List<T>(props: { items: T[] }): null;\nexport const A = () => <List<string> items={[]} />;\n",
		"panel.tsx:2 type arguments on a JSX element are not supported",
	],
	[
		"a children attribute next to JSX children",
		'declare function Panel(props: { children: string }): null;\nexport const A = () => <Panel children="a">b</Panel>;\n',
		'panel.tsx:2 the element has both a "children" attribute and JSX children',
	],
	[
		"a JSX string attribute that spans lines",
		'export const A = () => (\n\t<box\n\t\ttitle="one\n\t\ttwo"\n\t/>\n);\n',
		"panel.tsx:3 a JSX string attribute may not span lines",
	],
	[
		"a #! line",
		"#!/usr/bin/env bun\nexport const a = 1;\n",
		"data.ts:1 a #! line is not supported: the generated header must be the first line",
		{ file: "data.ts" },
	],
	[
		"a syntax error",
		"export const a = 1;\nexport const b = ;\n",
		"data.ts:2 syntax error: Expression expected.",
		{ file: "data.ts" },
	],
	[
		"React in a data module",
		'import { useState } from "react";\nexport const a = useState;\n',
		'data.ts:1 a data module may not import "react": it holds design metadata and samples only',
		{ file: "data.ts", isDataModule: true },
	],
	[
		"OpenTUI in a data module",
		'export const a = 1;\nimport { TextAttributes } from "@opentui/core";\nexport const b = TextAttributes;\n',
		'data.ts:2 a data module may not import "@opentui/core": it holds design metadata and samples only',
		{ file: "data.ts", isDataModule: true },
	],
];

for (const [name, text, expected, overrides] of CASES) {
	test(`rejects ${name}`, () => {
		assert.deepEqual(reject(text, overrides), [expected]);
	});
}

test("every issue in a file is reported, in line order", () => {
	assert.deepEqual(
		reject(
			[
				'import { createRoot } from "@opentui/react";',
				"export const A = () => (",
				"\t<box gap={1}>",
				"\t\t<scrollbox />",
				"\t</box>",
				");",
				"export const b = createRoot;",
				"",
			].join("\n"),
		),
		[
			'panel.tsx:1 "createRoot" may only be imported by a file listed in the manifest\'s "entries"',
			'panel.tsx:3 unsupported <box> prop "gap"',
			"panel.tsx:4 unsupported intrinsic <scrollbox>",
		],
	);
});

test("a file listed in entries may import createCliRenderer and createRoot", () => {
	const result = convertSource({
		file: "entry.tsx",
		text: 'import { createCliRenderer } from "@opentui/core";\nimport { createRoot } from "@opentui/react";\nexport const a = [createCliRenderer, createRoot];\n',
		files: new Set(["entry.tsx"]),
		theme: "theme",
		exists: (path) => TREE.includes(path),
		isEntry: true,
	});
	assert.deepEqual(result.issues, []);
	assert.match(
		result.body ?? "",
		/import \{ createCliRenderer \} from "@underactive\/pi-topping-opentui\/core";\nimport \{ createRoot \} from "@underactive\/pi-topping-opentui\/react";/,
	);
});

test("declare forms are erasable and pass", () => {
	const result = convertSource({
		file: "data.ts",
		text: [
			"declare enum Tone {",
			"\tOn,",
			"}",
			"declare namespace Shapes {",
			"\tconst a: number;",
			"}",
			"declare global {",
			"\tnamespace Extra {",
			"\t\tinterface Thing {}",
			"\t}",
			"}",
			"export type T = Tone | typeof Shapes.a | Extra.Thing;",
			"",
		].join("\n"),
		files: new Set(["data.ts"]),
		theme: "theme",
		exists: (path) => TREE.includes(path),
	});
	assert.deepEqual(result.issues, []);
});
