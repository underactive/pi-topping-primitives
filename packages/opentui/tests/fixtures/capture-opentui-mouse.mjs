// Capture hit behavior from real OpenTUI, not the pi runtime. Run in a scratch directory
// containing this script and a link to the mockup repository's node_modules:
//   cp packages/opentui/tests/fixtures/capture-opentui-mouse.mjs "$SCRATCH/"
//   ln -s "$MOCKUPS/node_modules" "$SCRATCH/node_modules"
//   (cd "$SCRATCH" && bun capture-opentui-mouse.mjs "$REPO/packages/opentui/tests/fixtures/opentui-mouse.json")
import { readFileSync, writeFileSync } from "node:fs";
import { createTestRenderer } from "@opentui/core/testing";
import { createRoot } from "@opentui/react";
import { createElement } from "react";

const at = (left, top) => ({ position: "absolute", left, top });
// `name` and `stop` are fixture metadata, stripped before the real element is created.
const tree = [
	"box",
	{ width: "100%", height: "100%", name: "root" },
	[
		"box",
		{ ...at(2, 1), width: 8, height: 3, zIndex: 5, name: "high" },
		["text", {}, "HIGH"],
	],
	[
		"box",
		{ ...at(5, 2), width: 8, height: 3, zIndex: 1, name: "low" },
		["text", {}, "LOW"],
	],
	[
		"box",
		{ ...at(16, 1), width: 8, height: 3, zIndex: 2, name: "first" },
		["text", {}, "FIRST"],
	],
	[
		"box",
		{ ...at(19, 2), width: 8, height: 3, zIndex: 2, name: "second" },
		["text", {}, "SECOND"],
	],
	[
		"box",
		{ ...at(30, 1), width: 10, height: 4, zIndex: 0, name: "parentA" },
		[
			"box",
			{ ...at(2, 1), width: 6, height: 2, zIndex: 10, name: "childA" },
			["text", {}, "CHILD"],
		],
	],
	[
		"box",
		{ ...at(34, 2), width: 8, height: 3, zIndex: 5, name: "uncleB" },
		["text", {}, "UNCLE"],
	],
	[
		"box",
		{
			...at(46, 1),
			width: 12,
			height: 6,
			border: true,
			paddingLeft: 1,
			paddingTop: 1,
			name: "outerAbs",
		},
		[
			"box",
			{ ...at(2, 1), width: 3, height: 1, name: "innerAbs" },
			["text", { name: "absText" }, "ABS"],
		],
	],
	[
		"box",
		{
			...at(2, 8),
			width: 12,
			height: 5,
			border: true,
			paddingLeft: 2,
			paddingRight: 2,
			paddingTop: 1,
			overflow: "hidden",
			name: "clip",
		},
		[
			"box",
			{ width: 30, height: 1, flexShrink: 0, name: "wide" },
			["text", {}, "0123456789ABCDEFGHIJKLMNOPQRST"],
		],
	],
	[
		"box",
		{ ...at(20, 8), width: 20, height: 6, name: "dialog" },
		[
			"box",
			{ width: 18, height: 4, border: true, name: "pane", stop: true },
			[
				"box",
				{ height: 1, flexDirection: "row", name: "row" },
				["text", { name: "text" }, "stop here"],
			],
		],
	],
];
const points = [
	["zIndex over document order", 6, 2],
	["equal zIndex favors later sibling", 20, 2],
	["zIndex stays within parent", 35, 2],
	["text inside absolute box", 49, 3],
	["clipped child content", 6, 10],
	["clipped child in padding", 12, 10],
	["border clips child and hits box", 13, 10],
	["clipped child beyond box", 16, 10],
	["stop on nested ancestor", 22, 9],
];
const events = [];
function element(spec) {
	if (typeof spec === "string") return spec;
	const [type, metadata, ...children] = spec;
	const { name, stop, ...props } = metadata;
	if (name)
		props.onMouseDown = (event) => {
			events.push({
				name,
				type: event.type,
				x: event.x,
				y: event.y,
				target: { x: event.currentTarget.x, y: event.currentTarget.y },
			});
			if (stop) event.stopPropagation();
		};
	return createElement(type, props, ...children.map(element));
}
const ui = await createTestRenderer({
	width: 64,
	height: 16,
	consoleMode: "disabled",
});
createRoot(ui.renderer).render(element(tree));
const settle = async () => {
	for (let i = 0; i < 6; i++) {
		await new Promise((resolve) => setTimeout(resolve, 10));
		await ui.flush();
	}
	await ui.renderOnce();
};
await settle();
const cases = [];
for (const [name, x, y] of points) {
	events.length = 0;
	ui.renderer.stdin.emit("data", Buffer.from(`\x1b[<0;${x + 1};${y + 1}M`));
	await settle();
	const press = [...events];
	events.length = 0;
	ui.renderer.stdin.emit("data", Buffer.from(`\x1b[<0;${x + 1};${y + 1}m`));
	await settle();
	cases.push({ name, x, y, press, release: [...events] });
}
await ui.renderer.destroy();
const version = JSON.parse(
	readFileSync("node_modules/@opentui/core/package.json", "utf8"),
).version;
const path = process.argv[2];
if (!path) throw new Error("supply the output fixture path");
writeFileSync(
	path,
	`${JSON.stringify({ opentui: version, width: 64, height: 16, tree, cases }, null, "\t")}\n`,
);
process.stdout.write(
	`captured ${cases.length} hit probes with OpenTUI ${version} and bun ${Bun.version}\n`,
);
process.exit(0);
