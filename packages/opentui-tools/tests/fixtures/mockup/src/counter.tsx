// The fixture dialog: a counter, a list with a cursor, and a clock.
import { useTerminalDimensions } from "@opentui/react";
import { useState } from "react";
import { ROWS, type Row, SWATCHES } from "./data";
import { theme } from "./theme";
import { Line, Panel, useKeys } from "./ui";
import { Badge } from "./widgets";

/** Drawn once, while the module loads: a parity run pins the generator. */
const TINT =
	SWATCHES[Math.floor(Math.random() * SWATCHES.length)] ?? theme.cyan;

export type CounterResult = { applied: boolean; count: number };

/** Two lines with no box of their own: the panel lays them out. */
function Head({
	count,
	clock,
	armed,
}: {
	count: number;
	clock: string;
	armed: boolean;
}) {
	return (
		<>
			<Line label="count" value={String(count)} hot={armed} />
			<Line label="clock" value={clock} bg={theme.button} />
		</>
	);
}

export function Counter({
	onDone,
	start = 0,
	title,
}: {
	onDone: (result: CounterResult) => void;
	start?: number;
	title: string;
}) {
	const { width, height } = useTerminalDimensions();
	const [count, setCount] = useState(start);
	const [row, setRow] = useState(0);
	const [armed, setArmed] = useState(false);
	const [closed, setClosed] = useState(false);

	useKeys((key) => {
		if (key.name === "up") setRow((r) => Math.max(0, r - 1));
		else if (key.name === "down")
			setRow((r) => Math.min(ROWS.length - 1, r + 1));
		else if (key.name === "space") setArmed((a) => !a);
		else if (key.sequence === "+") setCount((c) => c + 1);
		else if (key.name === "t") setTimeout(() => setCount((c) => c + 10), 40);
		else if (key.name === "escape") setClosed(true);
		else if (key.name === "return") onDone({ applied: true, count });
	});

	const now = new Date(Date.now());
	const clock = [now.getHours(), now.getMinutes(), now.getSeconds()]
		.map((part) => String(part).padStart(2, "0"))
		.join(":");

	if (closed) return <text fg={theme.red}>closed at {count}</text>;
	return (
		<Panel title={title} width={34}>
			<Head count={count} clock={clock} armed={armed} />
			{ROWS.map((item: Row, index) => (
				<box key={item.id} height={1} flexDirection="row">
					<text fg={index === row ? theme.accent : theme.muted}>
						{index === row ? "› " : "  "}
					</text>
					<text fg={theme.text}>{item.label} </text>
					<Badge tone={item.tone}>{item.tone}</Badge>
				</box>
			))}
			<text fg={TINT}>
				── {width}×{height} ──
			</text>
		</Panel>
	);
}
