/**
 * The whitelist. Everything the converter accepts from a mockup is named here;
 * anything else is reported as `file:line` and nothing is written.
 *
 * Every table is frozen: a second copy of this package in one process must not
 * be able to widen the first copy's rules.
 */

/** The runtime package that generated code imports. */
export const RUNTIME_PACKAGE = "@underactive/pi-topping-opentui";

/**
 * The TypeScript version whose printer produced the committed output. The
 * printer decides every byte of a generated body, so a different version is a
 * different converter: `convert` refuses to run on one.
 */
export const PRINTER_TYPESCRIPT_VERSION = "5.9.3";

/** Lower-case JSX tags the runtime can draw. */
export const INTRINSICS: readonly string[] = Object.freeze(["box", "text"]);

/** Props the runtime reads on `<box>`. */
export const BOX_PROPS: readonly string[] = Object.freeze([
	"key",
	"width",
	"height",
	"minWidth",
	"minHeight",
	"maxWidth",
	"maxHeight",
	"flexDirection",
	"flexGrow",
	"flexShrink",
	"justifyContent",
	"alignItems",
	"alignSelf",
	"padding",
	"paddingLeft",
	"paddingRight",
	"paddingTop",
	"paddingBottom",
	"backgroundColor",
	"border",
	"borderStyle",
	"borderColor",
	"title",
	"position",
	"top",
	"left",
	"right",
	"bottom",
	"zIndex",
	"overflow",
	"onMouseDown",
	"onMouseScroll",
]);

/** Props the runtime reads on `<text>`. */
export const TEXT_PROPS: readonly string[] = Object.freeze([
	"key",
	"fg",
	"bg",
	"attributes",
	"onMouseDown",
	"onMouseScroll",
]);

/** One `@opentui/*` module the converter knows how to redirect. */
export interface OpenTuiModuleRule {
	/** Subpath of {@link RUNTIME_PACKAGE} that stands in for the module. */
	readonly subpath: string;
	/** Names a component file may import. */
	readonly names: readonly string[];
	/** Names only a file listed in the manifest's `entries` may import. */
	readonly entryOnly: readonly string[];
}

/** The `@opentui/*` modules a mockup may import, and what each may give. */
export const OPENTUI_MODULES: Readonly<Record<string, OpenTuiModuleRule>> =
	Object.freeze({
		"@opentui/react": Object.freeze({
			subpath: "react",
			names: Object.freeze([
				"useKeyboard",
				"useTerminalDimensions",
				"useRenderer",
			]),
			entryOnly: Object.freeze(["createRoot"]),
		}),
		"@opentui/core": Object.freeze({
			subpath: "core",
			names: Object.freeze(["TextAttributes", "CliRenderer", "MouseEvent"]),
			entryOnly: Object.freeze(["createCliRenderer"]),
		}),
	});

/** Bare specifiers that pass through unchanged. */
export const PASSTHROUGH_MODULES: readonly string[] = Object.freeze(["react"]);

/** The only names the runtime's theme module shares with a mockup theme. */
export const THEME_NAMES: readonly string[] = Object.freeze(["theme"]);

/** Identifiers the emit introduces; a mockup may not use them. */
export const RESERVED_IDENTIFIERS: readonly string[] = Object.freeze([
	"__h",
	"__Fragment",
]);

/** Props allowed on an intrinsic, or `undefined` when the tag is not one. */
export function intrinsicProps(tag: string): readonly string[] | undefined {
	if (tag === "box") return BOX_PROPS;
	if (tag === "text") return TEXT_PROPS;
	return undefined;
}
