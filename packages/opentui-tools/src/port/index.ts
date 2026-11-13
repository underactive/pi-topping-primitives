/**
 * The port: a deterministic converter from React-on-OpenTUI mockup source to
 * plain TypeScript that Pi's loader runs, and the check that keeps the
 * generated files honest.
 *
 * @example
 * const manifest = loadManifest("opentui-port.json");
 * const result = convert(manifest);
 * if (result.issues.length === 0) writeGenerated(manifest, result);
 * const { ok } = check(manifest, { offline: true });
 */
export {
	type CheckOptions,
	type CheckProblem,
	type CheckProblemKind,
	type CheckResult,
	check,
	formatProblem,
} from "./check.js";
export {
	type ConvertResult,
	convert,
	type GeneratedFile,
	listOutputFiles,
	type WriteReport,
	writeGenerated,
} from "./convert.js";
export {
	type ConvertSourceInput,
	type ConvertSourceResult,
	convertSource,
	formatIssue,
	type PortIssue,
} from "./convert-source.js";
export {
	formatHeader,
	type GeneratedHeader,
	parseGenerated,
	sha256,
} from "./header.js";
export { cleanJsxText } from "./jsx-text.js";
export {
	isManifestError,
	loadManifest,
	MANIFEST_FILE,
	ManifestError,
	outputPathFor,
	type PortManifest,
	parseManifest,
} from "./manifest.js";
export {
	BOX_PROPS,
	INTRINSICS,
	OPENTUI_MODULES,
	type OpenTuiModuleRule,
	PASSTHROUGH_MODULES,
	PRINTER_TYPESCRIPT_VERSION,
	RESERVED_IDENTIFIERS,
	RUNTIME_PACKAGE,
	TEXT_PROPS,
	THEME_NAMES,
} from "./rules.js";
