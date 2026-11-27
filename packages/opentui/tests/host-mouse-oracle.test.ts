// Compare hit paths and outer origins to the fixture captured by real OpenTUI 0.8.3.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import { createElement, type ReactNode } from "react";
import type { MouseEvent } from "../src/core/index.js";
import { mount } from "./host-harness.js";

type Spec = string | readonly [string, Record<string, unknown>, ...Spec[]];
interface RecordedEvent {
	name: string;
	type: string;
	x: number;
	y: number;
	target: { x: number; y: number };
}
interface Probe {
	name: string;
	x: number;
	y: number;
	press: RecordedEvent[];
	release: RecordedEvent[];
}
const fixture = JSON.parse(
	readFileSync(
		new URL("./fixtures/opentui-mouse.json", import.meta.url),
		"utf8",
	),
) as {
	opentui: string;
	width: number;
	height: number;
	tree: Spec;
	cases: Probe[];
};

test("mouse fixture is a real OpenTUI capture with all layout probes", () => {
	assert.equal(fixture.opentui, "0.8.3");
	assert.ok(fixture.cases.length >= 9);
});

for (const probe of fixture.cases) {
	test(`mouse hit path matches OpenTUI: ${probe.name}`, () => {
		const seen: RecordedEvent[] = [];
		const element = (spec: Spec): ReactNode => {
			if (typeof spec === "string") return spec;
			const [kind, metadata, ...children] = spec;
			const { name, stop, ...props } = metadata;
			if (typeof name === "string")
				props.onMouseDown = (event: MouseEvent) => {
					assert.ok(event.currentTarget !== null);
					seen.push({
						name,
						type: event.type,
						x: event.x,
						y: event.y,
						target: { x: event.currentTarget.x, y: event.currentTarget.y },
					});
					if (stop === true) event.stopPropagation();
				};
			return createElement(kind, props, ...children.map(element));
		};
		const { mounted } = mount(element(fixture.tree), {
			width: fixture.width,
			height: fixture.height,
		});
		try {
			mounted.lines();
			const event: TuiMouseEvent = {
				type: "press",
				button: "left",
				x: probe.x,
				y: probe.y,
				screenX: probe.x,
				screenY: probe.y,
				width: fixture.width,
				height: fixture.height,
				shift: false,
				alt: false,
				ctrl: false,
			};
			mounted.handleMouse(event);
			assert.deepEqual(seen, probe.press);
			seen.length = 0;
			mounted.handleMouse({ ...event, type: "release" });
			assert.deepEqual(seen, probe.release);
		} finally {
			mounted.unmount();
		}
	});
}
