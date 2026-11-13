// Design metadata and samples. Listed in the manifest's dataModules.
import type { BadgeTone } from "./widgets";

export interface Row {
	id: string;
	label: string;
	tone: BadgeTone;
}

export const ROWS: Row[] = [
	{ id: "alpha", label: "Alpha", tone: "on" },
	{ id: "beta", label: "Beta", tone: "off" },
	{ id: "gamma", label: "Gamma", tone: "on" },
];

export const SWATCHES = ["#7dcfff", "#bb9af7", "#e0af68"] as const;
