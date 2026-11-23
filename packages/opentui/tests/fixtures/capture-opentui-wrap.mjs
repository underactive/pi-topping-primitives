// Regenerates opentui-wrap.json from real OpenTUI. Not run by the tests.
//
// It needs bun and a directory whose node_modules holds @opentui/core, @opentui/react and
// react, which is what the mockup repo is:
//
//   cd ../pi-topping-mockups
//   bun ../pi-topping-primitives/packages/opentui/tests/fixtures/capture-opentui-wrap.mjs
//   cd ../pi-topping-primitives && npx biome format --write packages/opentui/tests/fixtures
//
// Every case in the file keeps its `text` (a string, or the string children of one <text>)
// and its `width`; `lines` is replaced with the rows OpenTUI's word wrap makes of that text
// in a column of that width. To add a case, add an entry with those two fields and run this
// again.
//
// A row is read from the cells the text painted: the text has a background the box behind
// it does not, so a space the wrap kept shows and one it left out does not.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const modules = join(process.cwd(), "node_modules");
const { createElement } = await import(join(modules, "react/index.js"));
const { createRoot } = await import(join(modules, "@opentui/react/index.js"));
const { createTestRenderer } = await import(
	join(modules, "@opentui/core/testing.bun.js")
);
const opentui = JSON.parse(
	readFileSync(join(modules, "@opentui/core/package.json"), "utf8"),
).version;

const fixturePath = fileURLToPath(
	new URL("./opentui-wrap.json", import.meta.url),
);
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));

const BATCH = 100;
const FRAME_WIDTH = 60;
const strings = (text) => (Array.isArray(text) ? text : [text]);

/** Every text renderable under `node`, in document order. */
const textsUnder = (node, found = []) => {
	if (node.constructor.name.includes("Text")) found.push(node);
	for (const child of node.getChildren?.() ?? []) textsUnder(child, found);
	return found;
};

for (let start = 0; start < fixture.cases.length; start += BATCH) {
	const batch = fixture.cases.slice(start, start + BATCH);
	// A text is never taller than it has characters, plus one row for an empty one.
	const height = batch.reduce(
		(rows, entry) => rows + [...strings(entry.text).join("")].length + 2,
		4,
	);
	const { renderer, renderOnce, captureSpans, flush } =
		await createTestRenderer({
			width: FRAME_WIDTH,
			height,
			consoleMode: "disabled",
		});
	createRoot(renderer).render(
		createElement(
			"box",
			{ flexDirection: "column", width: FRAME_WIDTH },
			...batch.map((entry, index) =>
				createElement(
					"box",
					{
						key: index,
						width: entry.width,
						flexDirection: "column",
						flexShrink: 0,
						backgroundColor: "#333333",
					},
					createElement("text", { bg: "#ff0000" }, ...strings(entry.text)),
				),
			),
		),
	);
	for (let round = 0; round < 12; round += 1) {
		await new Promise((resolve) => setTimeout(resolve, 10));
		await flush();
	}
	await renderOnce();
	const rows = captureSpans().lines;
	const texts = textsUnder(renderer.root);
	if (texts.length !== batch.length) {
		throw new Error(`found ${texts.length} texts for ${batch.length} cases`);
	}
	texts.forEach((text, index) => {
		const lines = [];
		for (let row = 0; row < text.height; row += 1) {
			lines.push(
				rows[text.y + row].spans
					// Red is the text; the box behind it is grey.
					.filter((span) => span.bg.buffer[0] > 200)
					.map((span) => span.text)
					.join(""),
			);
		}
		batch[index].lines = lines;
	});
	await renderer.destroy();
}

fixture.opentui = opentui;
writeFileSync(fixturePath, `${JSON.stringify(fixture, null, "\t")}\n`);
console.log(
	`captured ${fixture.cases.length} texts with @opentui/core ${opentui} under bun ${Bun.version}`,
);
process.exit(0);
