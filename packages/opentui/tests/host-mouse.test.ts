// The mouse interface a pi host sees, including geometry from the published frame.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Component, TuiMouseEvent } from "@earendil-works/pi-tui";
import { createElement as h, useEffect, useState } from "react";
import type { MouseEvent } from "../src/core/index.js";
import { mount } from "./host-harness.js";

function pointer(
	type: TuiMouseEvent["type"],
	x: number,
	y: number,
	overrides: Partial<TuiMouseEvent> = {},
): TuiMouseEvent {
	return {
		type,
		button: "left",
		x,
		y,
		screenX: x,
		screenY: y,
		width: 20,
		height: 10,
		shift: false,
		alt: false,
		ctrl: false,
		...overrides,
	};
}

test("text bubbles through boxes, with absolute outer origins and modifiers", () => {
	const seen: unknown[] = [];
	const record = (name: string) => (event: MouseEvent) =>
		seen.push({
			name,
			type: event.type,
			button: event.button,
			x: event.x,
			y: event.y,
			target: event.currentTarget,
			modifiers: event.modifiers,
		});
	const harness = mount(
		h(
			"box",
			{ width: 15, height: 8 },
			h(
				"box",
				{
					position: "absolute",
					left: 2,
					top: 1,
					width: 8,
					height: 5,
					border: true,
					paddingLeft: 1,
					paddingTop: 1,
					onMouseDown: record("outer"),
				},
				h("text", { onMouseDown: record("text") }, "xy"),
			),
		),
		{ width: 15, height: 8 },
	);
	try {
		const left = 3;
		const top = 2;
		const mountWidth = 15;
		let mountHeight = 0;
		const host: Component = {
			render(width) {
				const lines = harness.mounted.lines();
				mountHeight = lines.length;
				return [
					...Array.from({ length: top }, () => " ".repeat(width)),
					...lines.map((line) => `${" ".repeat(left)}${line}`.padEnd(width)),
				];
			},
			invalidate() {},
			handleMouse(event) {
				const x = event.x - left;
				const y = event.y - top;
				if (x < 0 || y < 0 || x >= mountWidth || y >= mountHeight)
					return undefined;
				return harness.mounted.handleMouse({
					...event,
					x,
					y,
					width: mountWidth,
					height: mountHeight,
				});
			},
		};
		host.render(30);
		// The component starts at (7,4), and the mount is embedded at (3,2).
		const hostEvent = pointer("press", 7, 5, {
			screenX: 14,
			screenY: 9,
			width: 30,
			height: 12,
			shift: true,
			ctrl: true,
		});
		assert.equal(
			host.handleMouse?.({ ...hostEvent, x: 2, screenX: 9 }),
			undefined,
		);
		assert.equal(
			host.handleMouse?.({ ...hostEvent, y: 10, screenY: 14 }),
			undefined,
		);
		assert.deepEqual(host.handleMouse?.(hostEvent), { handled: true });
		assert.deepEqual(seen, [
			{
				name: "text",
				type: "down",
				button: 0,
				x: 14,
				y: 9,
				target: { x: 14, y: 9 },
				modifiers: { shift: true, alt: false, ctrl: true },
			},
			{
				name: "outer",
				type: "down",
				button: 0,
				x: 14,
				y: 9,
				target: { x: 12, y: 7 },
				modifiers: { shift: true, alt: false, ctrl: true },
			},
		]);
	} finally {
		harness.mounted.unmount();
	}
});

test("the published geometry survives state commits until the next frame read", () => {
	const seen: number[] = [];
	const Moving = () => {
		const [left, setLeft] = useState(0);
		return h(
			"box",
			{ width: 10, height: 2 },
			h("box", {
				position: "absolute",
				left,
				top: 0,
				width: 2,
				height: 1,
				onMouseDown: (event: MouseEvent) => {
					seen.push(event.currentTarget?.x ?? -1);
					setLeft(4);
				},
			}),
		);
	};
	const { mounted } = mount(h(Moving), { width: 10, height: 2 });
	try {
		assert.equal(
			mounted.handleMouse(pointer("press", 0, 0)),
			undefined,
			"nothing published yet",
		);
		mounted.lines();
		assert.deepEqual(mounted.handleMouse(pointer("press", 0, 0)), {
			handled: true,
		});
		assert.deepEqual(mounted.handleMouse(pointer("press", 0, 0)), {
			handled: true,
		});
		assert.deepEqual(seen, [0, 0]);
		mounted.lines();
		assert.equal(mounted.handleMouse(pointer("press", 0, 0)), undefined);
		assert.deepEqual(mounted.handleMouse(pointer("press", 4, 0)), {
			handled: true,
		});
		assert.deepEqual(seen, [0, 0, 4]);
	} finally {
		mounted.unmount();
	}
});

test("a removed painted child is never called but its live ancestors remain", () => {
	const seen: string[] = [];
	const Toggle = () => {
		const [visible, setVisible] = useState(true);
		return h(
			"box",
			{ width: 4, height: 1, onMouseDown: () => seen.push("parent") },
			visible
				? h("box", {
						width: 2,
						height: 1,
						onMouseDown: () => {
							seen.push("child");
							setVisible(false);
						},
					})
				: null,
		);
	};
	const { mounted } = mount(h(Toggle), { width: 4, height: 1 });
	try {
		mounted.lines();
		mounted.handleMouse(pointer("press", 0, 0));
		mounted.handleMouse(pointer("press", 0, 0));
		assert.deepEqual(seen, ["child", "parent", "parent"]);
	} finally {
		mounted.unmount();
	}
});

test("only a handled left press consumes input; wheel consumes visible rows and normalizes", () => {
	const seen: string[] = [];
	const { mounted } = mount(
		h("box", {
			width: 5,
			height: 2,
			onMouseDown: (e: MouseEvent) => seen.push(e.type),
			onMouseScroll: (e: MouseEvent) =>
				seen.push(`${e.type}:${e.scroll?.direction}:${e.scroll?.delta}`),
		}),
		{ width: 5, height: 8, fitContent: true },
	);
	try {
		assert.equal(mounted.lines().length, 2);
		for (const type of ["release", "click", "drag", "move"] as const)
			assert.equal(mounted.handleMouse(pointer(type, 0, 0)), undefined);
		for (const button of ["middle", "right", "none"] as const)
			assert.equal(
				mounted.handleMouse(pointer("press", 0, 0, { button })),
				undefined,
			);
		assert.equal(mounted.handleMouse(pointer("press", 5, 0)), undefined);
		assert.equal(
			mounted.handleMouse(pointer("wheel", 0, 2, { wheelDelta: 1 })),
			undefined,
		);
		for (const delta of [undefined, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
			assert.deepEqual(
				mounted.handleMouse(
					pointer("wheel", 0, 0, { button: "none", wheelDelta: delta }),
				),
				{ handled: true },
			);
		}
		assert.deepEqual(
			mounted.handleMouse(
				pointer("wheel", 0, 0, { button: "none", wheelDelta: -17 }),
			),
			{ handled: true },
		);
		assert.deepEqual(
			mounted.handleMouse(
				pointer("wheel", 0, 0, { button: "none", wheelDelta: 12 }),
			),
			{ handled: true },
		);
		assert.deepEqual(seen, ["scroll:up:1", "scroll:down:1"]);
	} finally {
		mounted.unmount();
	}
	assert.equal(mounted.handleMouse(pointer("press", 0, 0)), undefined);
});

test("unhandled cells remain selectable while wheels over them are consumed", () => {
	const { mounted } = mount(h("text", {}, "abc"), { width: 5, height: 1 });
	try {
		mounted.lines();
		assert.equal(mounted.handleMouse(pointer("press", 0, 0)), undefined);
		assert.deepEqual(
			mounted.handleMouse(
				pointer("wheel", 0, 0, { wheelDelta: 1, button: "none" }),
			),
			{ handled: true },
		);
	} finally {
		mounted.unmount();
	}
});

test("mouse updates and effects flush before return, and errors flush then rethrow without bubbling", () => {
	const effects: number[] = [];
	const seen: string[] = [];
	const error = new Error("mouse failed");
	const Probe = () => {
		const [count, setCount] = useState(0);
		useEffect(() => {
			effects.push(count);
		}, [count]);
		return h(
			"box",
			{ width: 8, height: 1, onMouseDown: () => seen.push("parent") },
			h(
				"text",
				{
					onMouseDown: () => {
						setCount(count + 1);
						throw error;
					},
				},
				String(count),
			),
		);
	};
	const { mounted } = mount(h(Probe), { width: 8, height: 1 });
	try {
		mounted.lines();
		assert.throws(
			() => mounted.handleMouse(pointer("press", 0, 0)),
			(caught: unknown) => caught === error,
		);
		assert.deepEqual(effects, [0, 1]);
		assert.equal(mounted.charFrame(), "1       ");
		assert.deepEqual(seen, []);
	} finally {
		mounted.unmount();
	}
});

test("stopPropagation and synchronous unmount prevent ancestor callbacks", () => {
	for (const action of ["stop", "unmount"] as const) {
		const seen: string[] = [];
		const holder: { close?: () => void } = {};
		const { mounted } = mount(
			h(
				"box",
				{ width: 4, height: 1, onMouseDown: () => seen.push("parent") },
				h(
					"text",
					{
						onMouseDown: (event: MouseEvent) => {
							seen.push("text");
							if (action === "stop") event.stopPropagation();
							else holder.close?.();
						},
					},
					"x",
				),
			),
			{ width: 4, height: 1 },
		);
		holder.close = () => mounted.unmount();
		mounted.lines();
		assert.deepEqual(mounted.handleMouse(pointer("press", 0, 0)), {
			handled: true,
		});
		assert.deepEqual(seen, ["text"], action);
		mounted.unmount();
	}
});
