/**
 * The process a single parity case runs in. Not part of the public API:
 * `runCaseInChild` starts it and reads the frame file it writes.
 *
 *   node [--conditions=compiled] child.js <outDir> <caseFile> <framesFile>
 *
 * Exit 0 with the frames written, or exit 1 with the reason on stderr.
 */
import { writeFileSync } from "node:fs";
import { serializeFrames } from "./frames.js";
import { runCase } from "./run.js";

const [outDir, caseFile, framesFile] = process.argv.slice(2);

try {
	if (
		outDir === undefined ||
		caseFile === undefined ||
		framesFile === undefined
	) {
		throw new Error("usage: child <outDir> <caseFile> <framesFile>");
	}
	writeFileSync(framesFile, serializeFrames(await runCase(outDir, caseFile)));
	// A component may leave a timer behind; the frames are written, so leave.
	process.exit(0);
} catch (error) {
	// The message first: it is the line a reader needs. Then where a component
	// threw, which is the cause's stack and not this runner's.
	const lines = [error instanceof Error ? error.message : String(error)];
	const cause = error instanceof Error ? error.cause : undefined;
	if (cause instanceof Error && cause.stack !== undefined) {
		lines.push(cause.stack);
	} else if (
		error instanceof Error &&
		error.name !== "Error" &&
		error.stack !== undefined
	) {
		// Not one of the runner's own messages: a loader or type error, whose
		// stack is the only clue to where it came from.
		lines.push(error.stack);
	}
	process.stderr.write(`${lines.join("\n")}\n`);
	process.exit(1);
}
