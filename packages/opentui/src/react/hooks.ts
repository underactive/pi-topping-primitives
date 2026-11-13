/**
 * Stand-ins for the `@opentui/react` hooks that converted mockups call.
 *
 * Contract:
 * - Every hook reads the bridge `mountOpenTui` provides and throws outside of one, because a
 *   silent default would hide a tree that was rendered by the wrong host.
 * - `useKeyboard` always calls the handler from the latest render, like OpenTUI's own hook,
 *   so a handler may close over state without being re-registered when it changes.
 */
import { useContext, useEffect, useRef } from "react";
import type { CliRenderer } from "../core/index.js";
import { type HostBridge, HostContext } from "./context.js";
import type { KeyEvent } from "./keys.js";

function useBridge(): HostBridge {
	const bridge = useContext(HostContext);
	if (bridge === null) {
		throw new Error(
			"OpenTUI hooks must render inside mountOpenTui() or showOpenTuiDialog()",
		);
	}
	return bridge;
}

/** Call `handler` for every key press the host receives while this component is mounted. */
export function useKeyboard(handler: (key: KeyEvent) => void): void {
	const { subscribe } = useBridge();
	const latest = useRef(handler);
	latest.current = handler;
	useEffect(() => subscribe((key) => latest.current(key)), [subscribe]);
}

/** The size the host gives the tree: the terminal for a full-screen mount, the dialog's budget in an overlay. */
export function useTerminalDimensions(): { width: number; height: number } {
	const { width, height } = useBridge();
	return { width, height };
}

/** The renderer handle; `destroy()` asks the host to close. */
export function useRenderer(): CliRenderer {
	return useBridge().renderer;
}
