/**
 * Parity: play a key script against converted components and compare every
 * cell with frames captured from real OpenTUI.
 *
 * @example
 * const { frames } = await runCaseInChild(manifest.outDir, caseFile);
 * const diff = diffFrames(loadFrames(goldenFile), frames);
 * if (!diff.equal) console.log(formatDiff(diff));
 */
export {
	loadCase,
	type ParityCase,
	type ParityStep,
	type PropSource,
	parseCase,
} from "./case.js";
export {
	FIXED_TIME,
	installDeterminism,
	RANDOM_SEED,
} from "./determinism.js";
export {
	type DiffOptions,
	type DiffSample,
	diffFrames,
	type FrameDiff,
	type FramesDiff,
	formatDiff,
} from "./diff.js";
export {
	type Frame,
	type FrameCell,
	frameFromCells,
	loadFrames,
	parseFrames,
	serializeFrames,
} from "./frames.js";
export {
	type ParityHostModule,
	type ParityMounted,
	type ParityThemeModule,
	runCase,
} from "./run.js";
export {
	type ChildOptions,
	type ChildRun,
	defaultNodeArguments,
	runCaseInChild,
} from "./spawn.js";
