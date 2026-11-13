/**
 * The clock, time zone and random numbers a parity run sees. The golden
 * generator in the mockup repository installs the same three, so a component
 * that shows the time or draws a colour at load renders the same on both sides.
 */

/** 2026-11-12T17:28:40Z, the instant every parity frame is rendered at. */
export const FIXED_TIME = Date.UTC(2026, 10, 12, 17, 28, 40);

/** The seed `Math.random` restarts from. */
export const RANDOM_SEED = 0x9e3779b9;

/**
 * Pin `Date.now`, `Math.random` and the time zone for this process.
 *
 * The random sequence restarts on every call. Call it again immediately before
 * importing the first generated module: one of them draws its palette while it
 * loads, so the sequence must be at its start then.
 *
 * @returns a function that puts the previous clock, generator and zone back.
 */
export function installDeterminism(): () => void {
	const previous = {
		now: Date.now,
		random: Math.random,
		zone: process.env.TZ,
	};
	process.env.TZ = "UTC";
	Date.now = () => FIXED_TIME;
	let seed = RANDOM_SEED;
	Math.random = () => {
		seed |= 0;
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return () => {
		Date.now = previous.now;
		Math.random = previous.random;
		if (previous.zone === undefined) delete process.env.TZ;
		else process.env.TZ = previous.zone;
	};
}
