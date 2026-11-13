import { theme } from "../theme";

export type BadgeTone = "on" | "off";

/** A chip: dark text on a bright background. */
export function Badge({
	tone,
	children,
}: {
	tone: BadgeTone;
	children?: string;
}) {
	return (
		<text fg={theme.ink} bg={tone === "on" ? theme.green : theme.offChip}>
			{" "}
			{children ?? tone}{" "}
		</text>
	);
}
