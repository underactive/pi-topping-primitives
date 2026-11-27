// A tiny mouse-driven dialog for a real-OpenTUI parity case.
import type { MouseEvent } from "@opentui/core";
import { useState } from "react";
import { theme } from "./theme";

export function MousePanel() {
	const [count, setCount] = useState(0);
	const onPress = (event: MouseEvent) => {
		if (event.button !== 0) return;
		setCount((value) => value + 1);
	};
	const onScroll = (event: MouseEvent) => {
		setCount(
			(value) => value + (event.scroll?.direction === "down" ? 10 : -10),
		);
	};
	return (
		<box
			width={16}
			height={5}
			border
			borderColor={theme.border}
			backgroundColor={theme.panel}
		>
			<text fg={theme.text}>count {count}</text>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI box is a terminal intrinsic, not HTML. */}
			<box height={1} onMouseDown={onPress} onMouseScroll={onScroll}>
				<text fg={theme.accent}>press or wheel</text>
			</box>
		</box>
	);
}
