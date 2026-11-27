// SGR decoding and pi's component-level gesture routing, independently of the renderer.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import { createMouseRouter } from "../src/parity/mouse.js";

const sgr = (bits: number, x: number, y: number, release = false) =>
	`\x1b[<${bits};${x + 1};${y + 1}${release ? "m" : "M"}`;

test("a handled press retains its component for release and same-cell click", () => {
	const events: TuiMouseEvent[] = [];
	const route = createMouseRouter(
		{
			handleMouse(event) {
				events.push(event);
				return event.type === "press" ? { handled: true } : undefined;
			},
		},
		10,
		4,
	);
	assert.equal(route("a"), false);
	assert.equal(route(sgr(4 | 8 | 16, 2, 1)), true);
	assert.equal(route(sgr(4 | 8 | 16, 2, 1, true)), true);
	assert.deepEqual(
		events.map((event) => event.type),
		["press", "release", "click"],
	);
	assert.deepEqual(events[0], {
		type: "press",
		button: "left",
		x: 2,
		y: 1,
		screenX: 2,
		screenY: 1,
		width: 10,
		height: 4,
		shift: true,
		alt: true,
		ctrl: true,
	});
	assert.equal(events[2]?.clickCount, 1);
});

test("a handled gesture routes drag and release outside and does not click after motion", () => {
	const events: TuiMouseEvent[] = [];
	const route = createMouseRouter(
		{
			handleMouse(event) {
				events.push(event);
				return event.type === "press" ? { handled: true } : undefined;
			},
		},
		10,
		4,
	);
	route(sgr(0, 1, 1));
	route(sgr(32, 14, 8));
	route(sgr(0, 14, 8, true));
	assert.deepEqual(
		events.map((event) => [event.type, event.x, event.y]),
		[
			["press", 1, 1],
			["drag", 14, 8],
			["release", 14, 8],
		],
	);
});

test("an unhandled left press follows pi selection fallback and routes an unmoved click", () => {
	const events: TuiMouseEvent[] = [];
	const route = createMouseRouter(
		{
			handleMouse(event) {
				events.push(event);
				return undefined;
			},
		},
		10,
		4,
	);
	route(sgr(0, 3, 2));
	route(sgr(0, 3, 2, true));
	assert.deepEqual(
		events.map((event) => event.type),
		["press", "release", "click"],
	);
	events.length = 0;
	route(sgr(0, 3, 2));
	route(sgr(32, 4, 2));
	route(sgr(0, 4, 2, true));
	assert.deepEqual(
		events.map((event) => event.type),
		["press", "drag", "release"],
	);
});

test("wheel is independently routed, with sign, modifiers and one-cell coordinates", () => {
	const events: TuiMouseEvent[] = [];
	const route = createMouseRouter(
		{
			handleMouse(event) {
				events.push(event);
				return event.type === "press" ? { handled: true } : undefined;
			},
		},
		10,
		4,
	);
	route(sgr(0, 1, 1));
	route(sgr(64 | 8, 8, 2));
	route(sgr(65 | 16, 8, 2));
	route(sgr(65, 20, 2));
	route(sgr(0, 1, 1, true));
	assert.deepEqual(
		events.map((event) => event.type),
		["press", "wheel", "wheel", "release", "click"],
	);
	assert.deepEqual(
		[events[1]?.button, events[1]?.wheelDelta, events[1]?.alt, events[1]?.x],
		["none", -1, true, 8],
	);
	assert.deepEqual(
		[events[2]?.button, events[2]?.wheelDelta, events[2]?.ctrl],
		["none", 1, true],
	);
});
