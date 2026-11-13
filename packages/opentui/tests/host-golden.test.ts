// The renderer against real OpenTUI. `fixtures/opentui-golden.json` holds tiny trees and the
// frames OpenTUI 0.8.3's test renderer painted for them; `fixtures/capture-opentui.mjs`
// regenerates it (bun, with the mockup repo's node_modules). Every cell is compared: the
// character, both colours and all eight attribute bits.
//
// The trees cover the semantics the dialogs depend on: a border with a title, a title that
// does not fit, the border styles, text shrinking and wrapping inside fixed-height rows, a
// growing spacer, space-between, overflow hidden next to the same tree without it, zIndex over
// document order, absolute positioning, percentage sizes, centring, padding, min and max
// width, multi-line text, an empty text, wide glyphs, a border over styled text, boxes too
// small for their border, and the attribute bits.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mount, styleRuns, type TreeSpec, tree } from "./host-harness.js";

interface GoldenCase {
	readonly name: string;
	readonly width: number;
	readonly height: number;
	readonly tree: TreeSpec;
	readonly chars: readonly string[];
	readonly colors: readonly string[];
}

const golden = JSON.parse(
	readFileSync(
		new URL("./fixtures/opentui-golden.json", import.meta.url),
		"utf8",
	),
) as { opentui: string; cases: readonly GoldenCase[] };

test("the fixture was captured from the OpenTUI version the mockups pin", () => {
	assert.equal(golden.opentui, "0.8.3");
	assert.ok(golden.cases.length >= 12);
});

for (const entry of golden.cases) {
	test(`paints like OpenTUI: ${entry.name}`, () => {
		const { mounted } = mount(tree(entry.tree), {
			width: entry.width,
			height: entry.height,
		});
		try {
			assert.deepEqual(mounted.charFrame().split("\n"), entry.chars);
			assert.deepEqual(mounted.cells().map(styleRuns), entry.colors);
		} finally {
			mounted.unmount();
		}
	});
}
