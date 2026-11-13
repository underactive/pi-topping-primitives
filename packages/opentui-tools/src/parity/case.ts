/**
 * A parity case: which converted component to mount, at what size, with which
 * props, and the key script to play. The same file drives the golden generator
 * in the mockup repository, so it holds nothing specific to either renderer.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";

/** `[label, data]` or `[label, data, waitMs]`. `data` is raw terminal bytes. */
export type ParityStep = readonly [
	label: string,
	data: string,
	waitMs?: number,
];

/** Where a prop's value comes from. */
export type PropSource =
	/** An export of a generated module, named by its path under `out`. */
	| { readonly import: readonly [module: string, name: string] }
	/** A JSON value, passed as is. */
	| { readonly value: unknown };

/** A validated case file. */
export interface ParityCase {
	/** The file's basename without `.json`. */
	readonly name: string;
	/** Generated module to import, relative to `out`, without an extension. */
	readonly module: string;
	/** The component's export name in that module. */
	readonly export: string;
	readonly width: number;
	readonly height: number;
	readonly props: Readonly<Record<string, PropSource>>;
	readonly steps: readonly ParityStep[];
}

const MODULE =
	/^(?:[A-Za-z0-9_@+-][A-Za-z0-9_@+.-]*\/)*[A-Za-z0-9_@+-][A-Za-z0-9_@+.-]*$/;
const KNOWN_KEYS: readonly string[] = [
	"module",
	"export",
	"width",
	"height",
	"props",
	"steps",
];

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSize(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/**
 * Validate parsed JSON as a case. Reports every problem at once.
 *
 * @throws Error listing what is wrong, each line prefixed by `origin`.
 */
export function parseCase(
	value: unknown,
	name: string,
	origin = `${name}.json`,
): ParityCase {
	const problems: string[] = [];
	if (!isRecord(value)) {
		throw new Error(`${origin}: a case must be a JSON object`);
	}
	for (const key of Object.keys(value)) {
		if (!KNOWN_KEYS.includes(key)) problems.push(`unknown key "${key}"`);
	}
	if (typeof value.module !== "string" || !MODULE.test(value.module)) {
		problems.push(
			`"module" must be a path under the generated directory without an extension, such as "topping/settings-dialog"`,
		);
	}
	if (typeof value.export !== "string" || value.export === "") {
		problems.push(`"export" must be the component's export name`);
	}
	if (!isSize(value.width) || !isSize(value.height)) {
		problems.push(`"width" and "height" must be whole numbers above zero`);
	}

	const props: Record<string, PropSource> = {};
	if (value.props !== undefined && !isRecord(value.props)) {
		problems.push(`"props" must be an object`);
	} else {
		for (const [key, source] of Object.entries(value.props ?? {})) {
			const imported = isRecord(source) ? source.import : undefined;
			if (
				isRecord(source) &&
				Array.isArray(imported) &&
				imported.length === 2 &&
				typeof imported[0] === "string" &&
				typeof imported[1] === "string" &&
				MODULE.test(imported[0]) &&
				!("value" in source)
			) {
				props[key] = { import: [imported[0], imported[1]] };
			} else if (
				isRecord(source) &&
				"value" in source &&
				!("import" in source)
			) {
				props[key] = { value: source.value };
			} else {
				problems.push(
					`"props": "${key}" must be { "import": [module, export] } or { "value": … }`,
				);
			}
		}
	}

	const steps: ParityStep[] = [];
	if (!Array.isArray(value.steps) || value.steps.length === 0) {
		problems.push(`"steps" must be a non-empty array`);
	} else {
		value.steps.forEach((step: unknown, index) => {
			const [label, data, waitMs] = Array.isArray(step) ? step : [];
			if (
				!Array.isArray(step) ||
				step.length < 2 ||
				step.length > 3 ||
				typeof label !== "string" ||
				typeof data !== "string" ||
				!(
					waitMs === undefined ||
					(typeof waitMs === "number" && Number.isFinite(waitMs) && waitMs >= 0)
				)
			) {
				problems.push(
					`"steps": step ${index} must be [label, data] or [label, data, waitMs]`,
				);
				return;
			}
			steps.push(waitMs === undefined ? [label, data] : [label, data, waitMs]);
		});
	}

	if (problems.length > 0) {
		throw new Error(
			[`${origin}:`, ...problems.map((problem) => `  ${problem}`)].join("\n"),
		);
	}
	return {
		name,
		module: value.module as string,
		export: value.export as string,
		width: value.width as number,
		height: value.height as number,
		props,
		steps,
	};
}

/**
 * Read and validate a case file. The case is named after the file.
 *
 * @throws Error when the file is missing, is not JSON or does not validate.
 */
export function loadCase(path: string): ParityCase {
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		throw new Error(`${path}: cannot read the case file`);
	}
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		throw new Error(
			`${path}: not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
	return parseCase(value, basename(path, ".json"), path);
}
