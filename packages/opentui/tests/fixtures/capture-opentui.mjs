// Regenerates opentui-golden.json from real OpenTUI. Not run by the tests.
//
// It needs bun and a directory whose node_modules holds @opentui/core, @opentui/react and
// react, which is what the mockup repo is:
//
//   cd ../pi-topping-mockups
//   bun ../pi-topping-primitives/packages/opentui/tests/fixtures/capture-opentui.mjs
//   cd ../pi-topping-primitives && npx biome format --write packages/opentui/tests/fixtures
//
// Every case in the file keeps its name, size and tree; `chars` and `colors` are replaced
// with what OpenTUI's test renderer paints for that tree. To add a case, add an entry with
// those three fields and run this again.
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

const goldenPath = fileURLToPath(
	new URL("./opentui-golden.json", import.meta.url),
);
const golden = JSON.parse(readFileSync(goldenPath, "utf8"));

/** `["box", props, ...children]` with string leaves, to React elements. */
const toElement = (node) =>
	typeof node === "string"
		? node
		: createElement(node[0], node[1], ...node.slice(2).map(toElement));

/** An RGBA with alpha above zero as lowercase hex, anything else as "-". */
const hex = (color) =>
	color && color.buffer[3] > 0
		? `#${[0, 1, 2].map((i) => color.buffer[i].toString(16).padStart(2, "0")).join("")}`
		: "-";

/** One row of cell styles as runs: `3x#ffffff/-/0 2x#9ece6a/#24283b/1`. */
const runs = (styles) => {
	const out = [];
	for (const style of styles) {
		const last = out.at(-1);
		if (last && last.style === style) last.count += 1;
		else out.push({ style, count: 1 });
	}
	return out.map((run) => `${run.count}x${run.style}`).join(" ");
};

for (const entry of golden.cases) {
	const { renderer, renderOnce, captureCharFrame, captureSpans, flush } =
		await createTestRenderer({
			width: entry.width,
			height: entry.height,
			consoleMode: "disabled",
		});
	createRoot(renderer).render(toElement(entry.tree));
	for (let round = 0; round < 6; round += 1) {
		await new Promise((resolve) => setTimeout(resolve, 5));
		await flush();
	}
	await renderOnce();
	entry.chars = captureCharFrame().replace(/\n$/, "").split("\n");
	entry.colors = captureSpans().lines.map((line) =>
		runs(
			line.spans.flatMap((span) =>
				Array(span.width).fill(
					`${hex(span.fg)}/${hex(span.bg)}/${span.attributes & 255}`,
				),
			),
		),
	);
	await renderer.destroy();
}

golden.opentui = opentui;
writeFileSync(goldenPath, `${JSON.stringify(golden, null, "\t")}\n`);
console.log(
	`captured ${golden.cases.length} trees with @opentui/core ${opentui} under bun ${Bun.version}`,
);
process.exit(0);
