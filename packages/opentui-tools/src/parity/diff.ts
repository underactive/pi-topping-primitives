/**
 * The differ: golden frames from real OpenTUI against frames from the converted
 * components. It counts, per frame, the character rows and the style cells that
 * differ, and keeps the first few differences to show whoever has to debug one.
 */
import type { Frame } from "./frames.js";

/** The counts for one frame. */
export interface FrameDiff {
	readonly index: number;
	readonly label: string;
	/** Rows whose characters differ, counting rows only one side has. */
	readonly charRows: number;
	/**
	 * Cells whose `fg/bg/attributes` differ, counting cells only one side has.
	 * A missing colour written as an empty string equals one written `null`.
	 */
	readonly styleCells: number;
	/** Set when the frames cannot be paired: a missing frame or another label. */
	readonly note?: string;
}

/** One difference, kept so a report can show it. */
export interface DiffSample {
	readonly frame: number;
	readonly label: string;
	readonly kind: "chars" | "style";
	/** 0-based row, and the 0-based column of the first difference in it. */
	readonly row: number;
	readonly column: number;
	/** The whole row for `chars`; one cell's style string for `style`. */
	readonly golden: string;
	readonly actual: string;
}

/** The outcome of comparing two frame lists. */
export interface FramesDiff {
	/** No differing row, no differing cell, same frames with the same labels. */
	readonly equal: boolean;
	/** One entry per frame index present on either side. */
	readonly frames: readonly FrameDiff[];
	readonly charRows: number;
	readonly styleCells: number;
	readonly goldenFrames: number;
	readonly actualFrames: number;
	/** The first differences found, at most `samples` of each kind. */
	readonly samples: readonly DiffSample[];
}

/** Options for {@link diffFrames}. */
export interface DiffOptions {
	/** How many differences of each kind to keep. Default 3. */
	readonly samples?: number;
}

/** Rows of a frame. One trailing empty row is a file ending, not content. */
function rowsOf(frame: Frame | undefined): string[] {
	if (frame === undefined) return [];
	const rows = frame.chars.split("\n");
	if (rows.length > 1 && rows[rows.length - 1] === "") rows.pop();
	return rows;
}

/**
 * A style string with a missing colour spelt `null`. Frames written by the
 * first capture script left a missing colour empty (`/#0f0f14/0`); the format
 * since says `null/#0f0f14/0`. They mean the same cell, so they compare equal.
 */
function canonicalStyle(style: string | undefined): string | undefined {
	if (style === undefined) return undefined;
	if (!style.startsWith("/") && !style.includes("//")) return style;
	const parts = style.split("/");
	if (parts.length !== 3) return style;
	const [fg, bg, attributes] = parts;
	return `${fg || "null"}/${bg || "null"}/${attributes}`;
}

/** Index of the first code point at which two rows differ. */
function firstDifference(left: string, right: string): number {
	const a = Array.from(left);
	const b = Array.from(right);
	const length = Math.max(a.length, b.length);
	for (let index = 0; index < length; index += 1) {
		if (a[index] !== b[index]) return index;
	}
	return length;
}

/**
 * Compare golden frames with rendered ones, cell by cell.
 *
 * Frames are paired by position. A frame only one side has, or a pair whose
 * labels differ, makes the result unequal: the golden then belongs to another
 * version of the case and has to be regenerated.
 */
export function diffFrames(
	golden: readonly Frame[],
	actual: readonly Frame[],
	options: DiffOptions = {},
): FramesDiff {
	const limit = options.samples ?? 3;
	const samples: DiffSample[] = [];
	let charSamples = 0;
	let styleSamples = 0;
	const frames: FrameDiff[] = [];

	const count = Math.max(golden.length, actual.length);
	for (let index = 0; index < count; index += 1) {
		const want = golden[index];
		const got = actual[index];
		const label = want?.label ?? got?.label ?? "";

		const wantRows = rowsOf(want);
		const gotRows = rowsOf(got);
		let charRows = 0;
		const rowCount = Math.max(wantRows.length, gotRows.length);
		for (let row = 0; row < rowCount; row += 1) {
			const left = wantRows[row];
			const right = gotRows[row];
			if (left === right) continue;
			charRows += 1;
			if (charSamples < limit) {
				charSamples += 1;
				samples.push({
					frame: index,
					label,
					kind: "chars",
					row,
					column: firstDifference(left ?? "", right ?? ""),
					golden: left ?? "",
					actual: right ?? "",
				});
			}
		}

		let styleCells = 0;
		const wantColors = want?.colors ?? [];
		const gotColors = got?.colors ?? [];
		const styleRows = Math.max(wantColors.length, gotColors.length);
		for (let row = 0; row < styleRows; row += 1) {
			const left = wantColors[row] ?? [];
			const right = gotColors[row] ?? [];
			const columns = Math.max(left.length, right.length);
			for (let column = 0; column < columns; column += 1) {
				if (
					left[column] === right[column] ||
					canonicalStyle(left[column]) === canonicalStyle(right[column])
				) {
					continue;
				}
				styleCells += 1;
				if (styleSamples < limit) {
					styleSamples += 1;
					samples.push({
						frame: index,
						label,
						kind: "style",
						row,
						column,
						golden: left[column] ?? "(no cell)",
						actual: right[column] ?? "(no cell)",
					});
				}
			}
		}

		const note =
			want === undefined
				? "not in the golden"
				: got === undefined
					? "not rendered"
					: want.label !== got.label
						? `label differs: golden "${want.label}", rendered "${got.label}"`
						: undefined;
		frames.push(
			note === undefined
				? { index, label, charRows, styleCells }
				: { index, label, charRows, styleCells, note },
		);
	}

	const charRows = frames.reduce((total, frame) => total + frame.charRows, 0);
	const styleCells = frames.reduce(
		(total, frame) => total + frame.styleCells,
		0,
	);
	return {
		equal:
			charRows === 0 &&
			styleCells === 0 &&
			frames.every((frame) => frame.note === undefined),
		frames,
		charRows,
		styleCells,
		goldenFrames: golden.length,
		actualFrames: actual.length,
		samples,
	};
}

/**
 * The report for one case: a line per frame, the totals, and the kept samples.
 * Every line is plain text; nothing here needs a terminal.
 */
export function formatDiff(diff: FramesDiff): string {
	const width = Math.max(
		5,
		...diff.frames.map((frame) => Array.from(frame.label).length),
	);
	const pad = (label: string): string =>
		label + " ".repeat(Math.max(0, width - Array.from(label).length));
	const lines = diff.frames.map(
		(frame) =>
			`frame ${String(frame.index).padStart(2)} ${pad(frame.label)}  char rows differing: ${frame.charRows}  style cells differing: ${frame.styleCells}${frame.note === undefined ? "" : `  (${frame.note})`}`,
	);
	lines.push(
		`TOTAL ${diff.goldenFrames} golden / ${diff.actualFrames} rendered frames  char rows differing: ${diff.charRows}  style cells differing: ${diff.styleCells}`,
	);
	if (diff.samples.length > 0) {
		lines.push("first differences (rows and columns count from 0):");
		for (const sample of diff.samples) {
			const where = `frame ${sample.frame} (${sample.label}) row ${sample.row} column ${sample.column}`;
			if (sample.kind === "chars") {
				lines.push(
					`  ${where}`,
					`    golden   |${sample.golden}|`,
					`    rendered |${sample.actual}|`,
				);
			} else {
				lines.push(
					`  ${where} style fg/bg/attrs: golden ${sample.golden}, rendered ${sample.actual}`,
				);
			}
		}
	}
	return lines.join("\n");
}
