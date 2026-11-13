// Shared pieces of the fixture mockup: a keyboard hook, a panel and a row.
import { type CliRenderer, TextAttributes } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
// biome-ignore lint/style/useImportType: left without `type` so the port has to add it
import { ReactNode, useRef } from "react";
import { theme } from "./theme";

export type Key = Parameters<Parameters<typeof useKeyboard>[0]>[0];

/** useKeyboard that always sees the latest handler. */
export function useKeys(handler: (key: Key) => void) {
	const ref = useRef(handler);
	ref.current = handler;
	useKeyboard((key) => ref.current(key));
}

/** Tear the renderer down and wait for it. */
export async function close(renderer: CliRenderer): Promise<void> {
	renderer.destroy();
	await renderer.closed;
}

/** A bordered panel whose props require children. */
export function Panel({
	title,
	width,
	children,
	focused = true,
}: {
	title: string;
	width: number;
	children: ReactNode;
	focused?: boolean;
}) {
	return (
		<box
			width={width}
			flexDirection="column"
			flexShrink={0}
			border
			borderStyle="rounded"
			borderColor={focused ? theme.borderFocus : theme.border}
			title={` ${title} `}
			backgroundColor={theme.panel}
			paddingLeft={1}
			paddingRight={1}
		>
			{children}
		</box>
	);
}

/** One label and value; `hot` draws the value bold. */
export function Line({
	label,
	value,
	hot = false,
	bg,
}: {
	label: string;
	value: string;
	hot?: boolean;
	bg?: string;
}) {
	return (
		<box
			height={1}
			flexDirection="row"
			{...(bg ? { backgroundColor: bg } : {})}
		>
			<text fg={theme.muted}>{label}</text>
			<text
				fg={hot ? theme.yellow : theme.text}
				attributes={hot ? TextAttributes.BOLD : TextAttributes.NONE}
			>
				{" "}
				{value}
			</text>
		</box>
	);
}
