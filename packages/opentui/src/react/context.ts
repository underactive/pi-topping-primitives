/**
 * The seam between the host and the hooks: one React context carrying what a mounted tree
 * may ask of its host.
 *
 * Contract:
 * - `HostContext` is created once per copy of this package. The hooks and the host must come
 *   from the same copy, and both must share one copy of `react`; a tree rendered by another
 *   copy sees no bridge and the hooks throw.
 * - A bridge is replaced, never mutated: a resize hands the tree a new object with the new
 *   size. `subscribe` and `renderer` keep their identity for the life of the mount, so a
 *   resize does not resubscribe keyboard handlers.
 */
import { createContext } from "react";
import type { CliRenderer } from "../core/index.js";
import type { KeyEvent } from "./keys.js";

/** What a host offers the tree it mounted. */
export interface HostBridge {
	/** Register a key handler; the returned function removes it. */
	subscribe(handler: (key: KeyEvent) => void): () => void;
	/** Columns the tree may lay out in. */
	readonly width: number;
	/** Rows the tree may lay out in. */
	readonly height: number;
	readonly renderer: CliRenderer;
}

/** Provided by `mountOpenTui`; read by the hooks in this subpath. */
export const HostContext = createContext<HostBridge | null>(null);
