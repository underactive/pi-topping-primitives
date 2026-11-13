/**
 * The frame format shared with the golden generator in the mockup repository:
 * one object per step, characters as rows joined by line breaks, and one style
 * string per cell.
 */
import { readFileSync } from "node:fs";

/** One captured screen. */
export interface Frame {
	/** The step's label, copied from the case file. */
	readonly label: string;
	/** Rows joined with `\n`; one trailing `\n` is allowed. */
	readonly chars: string;
	/** `colors[row][column]`: `fg/bg/attributes & 3`, colours as `#rrggbb` or `null`. */
	readonly colors: readonly (readonly string[])[];
}

/** One painted cell, as the runtime reports it. */
export interface FrameCell {
	readonly ch: string;
	readonly fg?: string | undefined;
	readonly bg?: string | undefined;
	readonly attrs: number;
}

/** Bold and dim: the two attributes both renderers are compared on. */
const COMPARED_ATTRIBUTES = 3;

/** Build a frame from the runtime's cell grid. */
export function frameFromCells(
	label: string,
	cells: readonly (readonly FrameCell[])[],
): Frame {
	return {
		label,
		chars: cells.map((row) => row.map((cell) => cell.ch).join("")).join("\n"),
		colors: cells.map((row) =>
			row.map(
				(cell) =>
					`${cell.fg ?? "null"}/${cell.bg ?? "null"}/${cell.attrs & COMPARED_ATTRIBUTES}`,
			),
		),
	};
}

/**
 * Validate parsed JSON as a list of frames.
 *
 * @throws Error naming `origin` and the first frame that is malformed.
 */
export function parseFrames(value: unknown, origin: string): Frame[] {
	if (!Array.isArray(value)) {
		throw new Error(`${origin}: expected a JSON array of frames`);
	}
	return value.map((item: unknown, index) => {
		const frame = item as Partial<Frame> | null;
		const valid =
			typeof frame === "object" &&
			frame !== null &&
			typeof frame.label === "string" &&
			typeof frame.chars === "string" &&
			Array.isArray(frame.colors) &&
			frame.colors.every(
				(row) =>
					Array.isArray(row) && row.every((cell) => typeof cell === "string"),
			);
		if (!valid) {
			throw new Error(
				`${origin}: frame ${index} must be { label, chars, colors } with one style string per cell`,
			);
		}
		return {
			label: frame.label as string,
			chars: frame.chars as string,
			colors: frame.colors as string[][],
		};
	});
}

/**
 * Read a golden or captured frame file.
 *
 * @throws Error when the file is missing, is not JSON or is not a frame list.
 */
export function loadFrames(path: string): Frame[] {
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		throw new Error(`${path}: cannot read the frame file`);
	}
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		throw new Error(
			`${path}: not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
	return parseFrames(value, path);
}

/**
 * The file form of a frame list: one frame per line, the layout the golden
 * generator writes, so two files can be compared line by line.
 */
export function serializeFrames(frames: readonly Frame[]): string {
	const lines = frames.map((frame) =>
		JSON.stringify({
			label: frame.label,
			chars: frame.chars,
			colors: frame.colors,
		}),
	);
	return `[\n${lines.join(",\n")}\n]\n`;
}
