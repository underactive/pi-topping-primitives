// The mount's lifecycle: the synchronous first frame, input, resize, theme changes, where
// errors go, and disposal. The hooks are exercised here too, since they only work mounted.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	Component,
	createElement as h,
	type ReactNode,
	useEffect,
	useState,
} from "react";
import type { Yoga, Node as YogaNode } from "yoga-layout/load";
import { withLayout, yoga } from "../src/host/layout.js";
import { mountOpenTui, type OpenTuiErrorInfo } from "../src/host/mount.js";
import { createElementNode, type HostElement } from "../src/host/tree.js";
import { HostContext } from "../src/react/context.js";
import {
	useKeyboard,
	useRenderer,
	useTerminalDimensions,
} from "../src/react/hooks.js";
import type { KeyEvent } from "../src/react/keys.js";
import { MOCKUP_PALETTE } from "../src/theme/palette.js";
import { resolveTheme } from "../src/theme/resolve.js";
import { fakeTheme, mount, settleCommits } from "./host-harness.js";

/** A one-line text. */
const line = (text: string) => h("text", { fg: "#ffffff" }, text);

/** Counts key presses; `onKey` sees every event. */
function Counter({ onKey }: { onKey?: (key: KeyEvent) => void }) {
	const [count, setCount] = useState(0);
	useKeyboard((key) => {
		onKey?.(key);
		setCount(count + 1);
	});
	return line(`count ${count}`);
}

/** Shows the size the host reports. */
function Size() {
	const { width, height } = useTerminalDimensions();
	return line(`${width}x${height}`);
}

/** Records every console call while `run` executes, and restores the console after. */
async function withSilentConsole(
	run: () => Promise<void> | void,
): Promise<unknown[][]> {
	const calls: unknown[][] = [];
	const methods = ["log", "info", "warn", "error", "debug"] as const;
	const saved = methods.map((name) => console[name]);
	for (const name of methods) {
		console[name] = (...args: unknown[]) => {
			calls.push([name, ...args]);
		};
	}
	try {
		await run();
	} finally {
		methods.forEach((name, index) => {
			const original = saved[index];
			if (original !== undefined) console[name] = original;
		});
	}
	return calls;
}

function Boom({ message }: { message: string }): ReactNode {
	throw new Error(message);
}

// --- first frame and input -----------------------------------------------------------------

test("the first frame is complete when mountOpenTui returns", () => {
	const harness = mount(line("ready"), { width: 8, height: 2 });
	assert.equal(harness.commits(), 1, "onCommit fired during the mount");
	assert.deepEqual(harness.rows(), ["ready   ", "        "]);
	harness.mounted.unmount();
});

test("a key typed straight after the mount reaches useKeyboard", async () => {
	const seen: string[] = [];
	const harness = mount(h(Counter, { onKey: (key) => seen.push(key.name) }), {
		width: 10,
		height: 1,
	});
	// No await between the mount and the key: the handler is already subscribed.
	harness.mounted.input("\x1b[B");
	assert.deepEqual(seen, ["down"]);
	await harness.settle();
	assert.deepEqual(harness.rows(), ["count 1   "]);
	harness.mounted.unmount();
});

/** A filter built from the last render's value, as the mockups write it. */
function Filter() {
	const [filter, setFilter] = useState("");
	useKeyboard((key) => {
		if (key.name === "backspace") setFilter(filter.slice(0, -1));
		else setFilter(filter + key.sequence);
	});
	return line(`[${filter}]`);
}

test("a key's update is committed before input() returns", () => {
	const harness = mount(h(Counter, {}), { width: 10, height: 1 });
	const before = harness.commits();
	harness.mounted.input("a");
	assert.equal(harness.commits(), before + 1);
	assert.deepEqual(harness.rows(), ["count 1   "]);
	harness.mounted.unmount();
});

test("a burst of keys in one task keeps every key", () => {
	// pi-tui hands a paste or fast typing to input() back to back, with no turn between keys.
	const harness = mount(h(Filter), { width: 10, height: 1 });
	for (const key of ["f", "a", "k", "e", " ", "d", "\x7f", "x"])
		harness.mounted.input(key);
	assert.deepEqual(harness.rows(), ["[fake x]  "]);
	harness.mounted.unmount();
});

test("effects of a key's commit have run when input() returns", () => {
	const log: number[] = [];
	const Logger = () => {
		const [count, setCount] = useState(0);
		useKeyboard(() => setCount(count + 1));
		useEffect(() => {
			log.push(count);
		}, [count]);
		return line(String(count));
	};
	const { mounted } = mount(h(Logger), { width: 2, height: 1 });
	mounted.input("a");
	mounted.input("b");
	assert.deepEqual(log, [0, 1, 2]);
	mounted.unmount();
});

test("useKeyboard always runs the handler from the latest render", async () => {
	const harness = mount(h(Counter, {}), { width: 10, height: 1 });
	// Each handler closes over its own render's count; a stale one would stay at 1.
	await harness.press("a");
	await harness.press("b");
	await harness.press("c");
	assert.deepEqual(harness.rows(), ["count 3   "]);
	assert.equal(harness.commits(), 4);
	harness.mounted.unmount();
});

test("every useKeyboard handler in the tree sees every key", async () => {
	const seen: string[] = [];
	const Listener = ({ label }: { label: string }) => {
		useKeyboard((key) => seen.push(`${label}:${key.name}`));
		return line(label);
	};
	const harness = mount(
		h("box", {}, h(Listener, { label: "a" }), h(Listener, { label: "b" })),
		{ width: 4, height: 2 },
	);
	await harness.press("\r");
	assert.deepEqual(seen, ["a:return", "b:return"]);
	harness.mounted.unmount();
});

test("frames are copies: changing one does not change the next", () => {
	const { mounted } = mount(line("abc"), { width: 4, height: 1 });
	const cells = mounted.cells();
	const first = cells[0]?.[0];
	if (first !== undefined) first.ch = "Z";
	cells.length = 0;
	const lines = mounted.lines();
	lines[0] = "changed";
	assert.equal(mounted.charFrame(), "abc ");
	assert.equal(mounted.cells()[0]?.[0]?.ch, "a");
	assert.notEqual(mounted.lines()[0], "changed");
	mounted.unmount();
});

// --- resize and theme ----------------------------------------------------------------------

test("resize changes the frame and what useTerminalDimensions reports at once", () => {
	const harness = mount(h(Size), { width: 12, height: 2 });
	assert.deepEqual(harness.rows(), ["12x2        ", "            "]);

	harness.mounted.resize(8, 3);
	assert.deepEqual(harness.rows(), ["8x3     ", "        ", "        "]);
	assert.equal(harness.commits(), 2);

	// The same size again is not a render.
	harness.mounted.resize(8, 3);
	assert.equal(harness.commits(), 2);
	harness.mounted.unmount();
});

test("resize keeps keyboard handlers subscribed", async () => {
	const seen: string[] = [];
	const harness = mount(h(Counter, { onKey: (key) => seen.push(key.name) }), {
		width: 10,
		height: 1,
	});
	harness.mounted.resize(12, 1);
	await harness.press("x");
	assert.deepEqual(seen, ["x"], "exactly one handler, called once");
	harness.mounted.unmount();
});

test("odd sizes are made whole and never negative", () => {
	const { mounted } = mount(h(Size), { width: 6.9, height: Number.NaN });
	assert.deepEqual(mounted.cells(), []);
	mounted.resize(-3, 1.5);
	assert.deepEqual(mounted.cells(), [[]]);
	mounted.resize(5, 1);
	assert.equal(mounted.charFrame(), "5x1  ");
	mounted.unmount();
});

test("setTheme repaints with the new theme without rendering again", () => {
	const node = h("box", {
		width: 2,
		height: 1,
		backgroundColor: "pi:selection",
	});
	const harness = mount(node, { width: 2, height: 1 });
	assert.equal(harness.mounted.cells()[0]?.[0]?.bg, "#2e3c64");
	assert.match(harness.mounted.lines()[0] ?? "", /48;2;46;60;100/);

	harness.mounted.setTheme(
		resolveTheme(fakeTheme({ selectedBg: "#010203" }, "256color")),
	);
	assert.equal(harness.mounted.cells()[0]?.[0]?.bg, "#010203");
	assert.match(harness.mounted.lines()[0] ?? "", /48;5;\d+m/);
	assert.equal(harness.commits(), 1);
	harness.mounted.unmount();
});

test("fitContent makes the frame as tall as its content, up to the height", () => {
	// Rows of a fixed height, the way the mockups' `Line` declares them.
	const row = (text: string) => h("box", { height: 1 }, line(text));
	const three = h("box", {}, row("one"), row("two"), row("three"));
	const fitted = mount(three, { width: 6, height: 10, fitContent: true });
	assert.deepEqual(fitted.rows(), ["one   ", "two   ", "three "]);
	fitted.mounted.unmount();

	// Too tall: the frame is the budget and shows the top of the content, which keeps its
	// natural layout. What does not fit is cut off; nothing is squeezed.
	const capped = mount(three, { width: 6, height: 2, fitContent: true });
	assert.deepEqual(capped.rows(), ["one   ", "two   "]);
	capped.mounted.unmount();

	// The same for content that could shrink: plain texts and a bordered box keep their
	// rows, so what is visible is exactly the top of the uncapped frame.
	const flexible = h(
		"box",
		{ border: true },
		line("one"),
		line("two"),
		line("three"),
	);
	const whole = mount(flexible, { width: 7, height: 9, fitContent: true });
	const cut = mount(flexible, { width: 7, height: 3, fitContent: true });
	assert.deepEqual(whole.rows(), [
		"┌─────┐",
		"│one  │",
		"│two  │",
		"│three│",
		"└─────┘",
	]);
	assert.deepEqual(cut.rows(), whole.rows().slice(0, 3));
	whole.mounted.unmount();
	cut.mounted.unmount();

	const empty = mount(null, { width: 6, height: 4, fitContent: true });
	assert.deepEqual(empty.mounted.lines(), []);
	empty.mounted.unmount();
});

// --- renderer handle -----------------------------------------------------------------------

test("useRenderer().destroy() calls onExit once and resolves closed", async () => {
	let exits = 0;
	let closed = false;
	const Quit = () => {
		const renderer = useRenderer();
		useKeyboard(() => {
			renderer.closed.then(() => {
				closed = true;
			});
			renderer.destroy();
			renderer.destroy();
		});
		return line("quit");
	};
	const harness = mount(h(Quit), {
		width: 4,
		height: 1,
		onExit: () => {
			exits += 1;
		},
	});
	await harness.press("q");
	assert.equal(exits, 1);
	assert.equal(closed, true);
	// destroy() only asks: the tree stays mounted until the host unmounts it.
	assert.deepEqual(harness.rows(), ["quit"]);
	harness.mounted.unmount();
});

test("unmount resolves closed for a component that is waiting on it", async () => {
	let closed: Promise<void> | undefined;
	const Waiter = () => {
		closed = useRenderer().closed;
		return line("wait");
	};
	const { mounted } = mount(h(Waiter), { width: 4, height: 1 });
	mounted.unmount();
	await closed;
});

// --- errors --------------------------------------------------------------------------------

test("an uncaught render error goes to onError, never to the console", async () => {
	const errors: { error: unknown; info: OpenTuiErrorInfo }[] = [];
	const consoleCalls = await withSilentConsole(async () => {
		const harness = mount(h(Boom, { message: "render failed" }), {
			width: 6,
			height: 1,
			onError: (error, info) => errors.push({ error, info }),
		});
		await harness.settle();
		// React has unmounted the tree; with a handler installed the frame is simply blank.
		assert.deepEqual(harness.rows(), ["      "]);
		harness.mounted.unmount();
	});

	assert.equal(errors.length, 1);
	assert.equal(errors[0]?.info.kind, "uncaught");
	assert.equal((errors[0]?.error as Error).message, "render failed");
	assert.match(errors[0]?.info.componentStack ?? "", /Boom/);
	assert.deepEqual(consoleCalls, []);
});

test("without onError an uncaught error is thrown from every frame read", async () => {
	const consoleCalls = await withSilentConsole(async () => {
		const harness = mount(h(Boom, { message: "nobody listening" }), {
			width: 6,
			height: 1,
		});
		await harness.settle();
		assert.throws(() => harness.mounted.cells(), /nobody listening/);
		assert.throws(() => harness.mounted.lines(), /nobody listening/);
		assert.throws(() => harness.mounted.charFrame(), /nobody listening/);
		harness.mounted.unmount();
	});
	assert.deepEqual(consoleCalls, []);
});

test("an error a boundary catches is reported as caught and the tree lives on", async () => {
	class Boundary extends Component<
		{ children: ReactNode },
		{ failed: boolean }
	> {
		override state = { failed: false };
		static getDerivedStateFromError() {
			return { failed: true };
		}
		override render() {
			return this.state.failed ? line("fallback") : this.props.children;
		}
	}
	const kinds: string[] = [];
	const consoleCalls = await withSilentConsole(async () => {
		const harness = mount(
			h(Boundary, null, h(Boom, { message: "contained" })),
			{ width: 8, height: 1, onError: (_error, info) => kinds.push(info.kind) },
		);
		await harness.settle();
		assert.deepEqual(harness.rows(), ["fallback"]);
		harness.mounted.unmount();
	});
	assert.deepEqual(kinds, ["caught"]);
	assert.deepEqual(consoleCalls, []);
});

test("an unsupported intrinsic and a hook without a host are uncaught errors", async () => {
	const messages: string[] = [];
	const onError = (error: unknown) => messages.push((error as Error).message);
	await withSilentConsole(async () => {
		const input = mount(h("input", {}), { width: 4, height: 1, onError });
		await input.settle();
		input.mounted.unmount();

		// A provider with no bridge is what a tree rendered by another copy of this package sees.
		const orphan = mount(h(HostContext.Provider, { value: null }, h(Size)), {
			width: 4,
			height: 1,
			onError,
		});
		await orphan.settle();
		orphan.mounted.unmount();
	});
	assert.equal(messages.length, 2);
	assert.match(messages[0] ?? "", /<input> is not supported/);
	assert.match(messages[1] ?? "", /must render inside mountOpenTui/);
});

test("a throwing onError is contained", async () => {
	const unhandled: unknown[] = [];
	const onUncaught = (error: unknown) => unhandled.push(error);
	process.on("uncaughtException", onUncaught);
	try {
		await withSilentConsole(async () => {
			const harness = mount(h(Boom, { message: "first" }), {
				width: 4,
				height: 1,
				onError: () => {
					throw new Error("handler failed");
				},
			});
			await harness.settle();
			// React would rethrow a failing error handler from a timer; give one the chance.
			await new Promise((resolve) => setTimeout(resolve, 5));
			harness.mounted.unmount();
		});
	} finally {
		process.off("uncaughtException", onUncaught);
	}
	assert.deepEqual(unhandled, []);
});

test("a key handler that throws does so out of input()", () => {
	const Thrower = () => {
		useKeyboard(() => {
			throw new Error("handler threw");
		});
		return line("x");
	};
	const { mounted } = mount(h(Thrower), { width: 1, height: 1 });
	assert.throws(() => mounted.input("a"), /handler threw/);
	mounted.unmount();
});

test("what handlers set before one threw is committed", () => {
	const Thrower = () => {
		useKeyboard(() => {
			throw new Error("handler threw");
		});
		return line("");
	};
	const harness = mount(h("box", {}, h(Counter, {}), h(Thrower)), {
		width: 10,
		height: 1,
	});
	assert.throws(() => harness.mounted.input("a"), /handler threw/);
	assert.deepEqual(harness.rows(), ["count 1   "]);
	// The next key still works.
	assert.throws(() => harness.mounted.input("b"), /handler threw/);
	assert.deepEqual(harness.rows(), ["count 2   "]);
	harness.mounted.unmount();
});

// --- disposal ------------------------------------------------------------------------------

test("unmount runs effect cleanups before it returns", () => {
	const log: string[] = [];
	const Timer = () => {
		useEffect(() => {
			const timer = setInterval(() => log.push("tick"), 1000);
			log.push("started");
			return () => {
				clearInterval(timer);
				log.push("stopped");
			};
		}, []);
		return line("t");
	};
	const { mounted } = mount(h(Timer), { width: 1, height: 1 });
	assert.deepEqual(log, ["started"]);
	mounted.unmount();
	// Synchronous: nothing was awaited, and the interval can no longer keep the process up.
	assert.deepEqual(log, ["started", "stopped"]);
});

test("after unmount keys go nowhere and frames are blank", async () => {
	const seen: string[] = [];
	const harness = mount(h(Counter, { onKey: (key) => seen.push(key.name) }), {
		width: 8,
		height: 1,
	});
	harness.mounted.unmount();
	harness.mounted.input("a");
	await harness.settle();
	assert.deepEqual(seen, []);
	assert.deepEqual(harness.rows(), ["        "]);
	// A second unmount, and a resize after it, are harmless.
	harness.mounted.unmount();
	harness.mounted.resize(4, 1);
	assert.deepEqual(harness.rows(), ["    "]);
});

test("a handler that unmounts the tree stops the handlers after it", () => {
	const seen: string[] = [];
	const holder: { unmount?: () => void } = {};
	const Closer = () => {
		useKeyboard(() => {
			seen.push("closer");
			holder.unmount?.();
		});
		return line("a");
	};
	const Bystander = () => {
		useKeyboard(() => seen.push("bystander"));
		return line("b");
	};
	const { mounted } = mount(h("box", {}, h(Closer), h(Bystander)), {
		width: 1,
		height: 2,
	});
	holder.unmount = () => mounted.unmount();
	mounted.input("x");
	assert.deepEqual(seen, ["closer"]);
});

test("unmount called from inside an effect completes once React is done rendering", async () => {
	const log: string[] = [];
	const holder: { unmount?: () => void } = {};
	const SelfClosing = () => {
		const [armed, setArmed] = useState(false);
		useKeyboard(() => setArmed(true));
		useEffect(() => {
			if (armed) holder.unmount?.();
			return () => {
				if (armed) log.push("cleaned up");
			};
		}, [armed]);
		return line(armed ? "armed" : "idle");
	};
	let commits = 0;
	const mounted = mountOpenTui(h(SelfClosing), {
		width: 5,
		height: 1,
		theme: MOCKUP_PALETTE,
		onCommit: () => {
			commits += 1;
		},
	});
	holder.unmount = () => mounted.unmount();
	mounted.input("x");
	await settleCommits(() => commits);
	assert.deepEqual(log, ["cleaned up"]);
	assert.equal(mounted.charFrame(), "     ");
});

/** A Yoga engine that counts the trees it hands out and the ones freed again. */
function countingEngine() {
	const counts = { created: 0, freedTrees: 0 };
	const engine = {
		...yoga,
		Node: {
			...yoga.Node,
			create(): YogaNode {
				const node = yoga.Node.create();
				counts.created += 1;
				const freeRecursive = node.freeRecursive.bind(node);
				node.freeRecursive = () => {
					counts.freedTrees += 1;
					freeRecursive();
				};
				return node;
			},
		},
	} as Yoga;
	return { engine, counts };
}

function hostTree(rows: number): HostElement {
	const root = createElementNode("box", {});
	for (let index = 0; index < rows; index += 1) {
		root.children.push(createElementNode("box", { height: 1 }));
	}
	return root;
}

test("every layout pass frees the Yoga tree it built", () => {
	const fixed = countingEngine();
	const rows = withLayout(
		fixed.engine,
		hostTree(3),
		{ width: 4, height: 9, fitContent: false },
		(_frame, _node, count) => count,
	);
	assert.equal(rows, 9);
	assert.deepEqual(fixed.counts, { created: 4, freedTrees: 1 });

	// Fitting content that fits is one pass.
	const fitted = countingEngine();
	assert.equal(
		withLayout(
			fitted.engine,
			hostTree(3),
			{ width: 4, height: 9, fitContent: true },
			(_frame, _node, count) => count,
		),
		3,
	);
	assert.deepEqual(fitted.counts, { created: 4, freedTrees: 1 });

	// Content taller than the budget is still one pass: it is laid out whole and cut.
	const capped = countingEngine();
	assert.equal(
		withLayout(
			capped.engine,
			hostTree(3),
			{ width: 4, height: 2, fitContent: true },
			(_frame, _node, count) => count,
		),
		2,
	);
	assert.deepEqual(capped.counts, { created: 4, freedTrees: 1 });
});

test("the Yoga tree is freed when painting throws", () => {
	const { engine, counts } = countingEngine();
	assert.throws(
		() =>
			withLayout(
				engine,
				hostTree(2),
				{ width: 4, height: 4, fitContent: false },
				() => {
					throw new Error("paint failed");
				},
			),
		/paint failed/,
	);
	assert.deepEqual(counts, { created: 3, freedTrees: 1 });
});
