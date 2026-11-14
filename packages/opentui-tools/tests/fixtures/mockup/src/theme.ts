// The mockup palette. A port never emits this file: imports of it are
// redirected to the runtime's theme module. The keys it uses hold what
// `MOCKUP_PALETTE` holds for them.
export const theme = {
	backdrop: "#0f0f14",
	panel: "#1a1c1d",
	button: "#24283b",
	selection: "#2e3c64",
	selectionDim: "#232433",
	border: "#768186",
	borderFocus: "#cd9a22",
	text: "#c0caf5",
	textDim: "#a9b1d6",
	muted: "#565f89",
	offChip: "#414868",
	accent: "#7aa2f7",
	cyan: "#7dcfff",
	green: "#9ece6a",
	yellow: "#e0af68",
	red: "#f7768e",
	magenta: "#bb9af7",
	ink: "#16161e",
} as const;
