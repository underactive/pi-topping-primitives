/**
 * The converter for one file: React-on-OpenTUI source in, plain TypeScript out.
 *
 * Pure. It reads nothing but its arguments (the file system is reached only
 * through `exists`), so the same input gives the same body on every machine.
 * What it does, in full:
 *
 *   - JSX becomes `__h(tag, props, ...children)` and `__Fragment`, with a JSX
 *     compiler's text-whitespace rule, and one import of both names is added.
 *   - `@opentui/react`, `@opentui/core` and the mockup theme module are
 *     redirected to the runtime package; relative imports get the `.ts` suffix a
 *     NodeNext consumer needs.
 *   - A named import the file never uses as a value is marked `type`, which is
 *     what a compiling loader does silently and a type-stripping one cannot.
 *   - Anything outside the whitelist is an issue. It guesses at nothing.
 */
import { posix } from "node:path";
import ts from "typescript";
import { cleanJsxText, findEntity } from "./jsx-text.js";
import { moduleCandidates } from "./manifest.js";
import {
	INTRINSICS,
	intrinsicProps,
	OPENTUI_MODULES,
	PASSTHROUGH_MODULES,
	RESERVED_IDENTIFIERS,
	RUNTIME_PACKAGE,
	THEME_NAMES,
} from "./rules.js";

/** One thing the converter refused, located in the mockup source. */
export interface PortIssue {
	/** Path relative to the manifest's `source`. */
	readonly file: string;
	/** 1-based line, or 0 when the issue is about the whole file. */
	readonly line: number;
	readonly message: string;
}

/** `file:line message`, the form every report uses. */
export function formatIssue(issue: PortIssue): string {
	return issue.line > 0
		? `${issue.file}:${issue.line} ${issue.message}`
		: `${issue.file} ${issue.message}`;
}

/** Everything the converter needs to know about one file and its neighbours. */
export interface ConvertSourceInput {
	/** Path relative to the mockup source root, `/`-separated. */
	readonly file: string;
	/** The file's text. */
	readonly text: string;
	/** Every file the port emits; a relative import must land on one of them. */
	readonly files: ReadonlySet<string>;
	/** The theme module, relative to the source root, without an extension. */
	readonly theme: string;
	/** Whether `path`, relative to the source root, is a file in the mockup. */
	readonly exists: (path: string) => boolean;
	/** The file may import `createCliRenderer`/`createRoot`. */
	readonly isEntry?: boolean;
	/** The file is listed in `dataModules`: no OpenTUI, no React. */
	readonly isDataModule?: boolean;
}

/** A body ready for its header, or the issues that stopped the conversion. */
export interface ConvertSourceResult {
	/** The printed module, LF line endings. `undefined` when there are issues. */
	readonly body: string | undefined;
	readonly issues: readonly PortIssue[];
}

/** JSX nodes the visitor turns into calls. */
type JsxNode = ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment;

function isJsxNode(node: ts.Node): node is JsxNode {
	return (
		ts.isJsxElement(node) ||
		ts.isJsxSelfClosingElement(node) ||
		ts.isJsxFragment(node)
	);
}

/** What a specifier is replaced with, and how its names are checked. */
interface Target {
	readonly specifier: string;
	/** Names that may be imported; `undefined` means any. */
	readonly names?: readonly string[];
	/** Shown in the issue when a name is not in `names`. */
	readonly from?: string;
}

/** Diagnostics from the parser alone, through the public program API. */
function syntaxIssues(source: ts.SourceFile, file: string): PortIssue[] {
	const host: ts.CompilerHost = {
		getSourceFile: (name) => (name === source.fileName ? source : undefined),
		getDefaultLibFileName: () => "lib.d.ts",
		writeFile: () => {},
		getCurrentDirectory: () => "/",
		getCanonicalFileName: (name) => name,
		useCaseSensitiveFileNames: () => true,
		getNewLine: () => "\n",
		fileExists: (name) => name === source.fileName,
		readFile: () => undefined,
	};
	const program = ts.createProgram({
		rootNames: [source.fileName],
		options: { noResolve: true, noLib: true, jsx: ts.JsxEmit.Preserve },
		host,
	});
	return program.getSyntacticDiagnostics(source).map((diagnostic) => ({
		file,
		line: source.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1,
		message: `syntax error: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`,
	}));
}

/**
 * Names, out of `candidates`, that the file refers to somewhere a value is
 * needed. A name missing from the result is used only in types, or not at all.
 *
 * Deliberately generous: any identifier with the right text outside a type
 * position counts, whatever it binds to. Erring this way leaves an import as
 * the author wrote it; erring the other way would erase one that is needed.
 */
function valueUses(
	source: ts.SourceFile,
	candidates: ReadonlySet<string>,
): Set<string> {
	const used = new Set<string>();
	const walk = (node: ts.Node, inType: boolean): void => {
		if (ts.isImportDeclaration(node)) return;
		if (ts.isIdentifier(node)) {
			if (!inType && candidates.has(node.text)) used.add(node.text);
			return;
		}
		// `extends Base<T>` on a class evaluates `Base`; on an interface, and in
		// `implements`, it names a type. `fn<T>` as an expression evaluates `fn`.
		if (ts.isExpressionWithTypeArguments(node)) {
			const heritage = ts.isHeritageClause(node.parent)
				? node.parent
				: undefined;
			const typeOnly =
				heritage !== undefined &&
				!(
					heritage.token === ts.SyntaxKind.ExtendsKeyword &&
					ts.isClassLike(heritage.parent)
				);
			walk(node.expression, inType || typeOnly);
			for (const argument of node.typeArguments ?? []) walk(argument, true);
			return;
		}
		const typeContext =
			inType ||
			ts.isTypeNode(node) ||
			ts.isInterfaceDeclaration(node) ||
			ts.isTypeAliasDeclaration(node) ||
			ts.isTypeParameterDeclaration(node) ||
			(ts.isExportDeclaration(node) && node.isTypeOnly) ||
			(ts.isExportSpecifier(node) && node.isTypeOnly);
		ts.forEachChild(node, (child) => walk(child, typeContext));
	};
	walk(source, false);
	return used;
}

/** Local names of named imports that are not already marked `type`. */
function valueImportNames(source: ts.SourceFile): Set<string> {
	const names = new Set<string>();
	for (const statement of source.statements) {
		if (!ts.isImportDeclaration(statement)) continue;
		const clause = statement.importClause;
		if (clause === undefined) continue;
		if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
		const bindings = clause.namedBindings;
		if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
		for (const element of bindings.elements) {
			if (!element.isTypeOnly) names.add(element.name.text);
		}
	}
	return names;
}

/**
 * Convert one mockup file.
 *
 * @returns the printed body, or every issue found. Never both.
 */
export function convertSource(input: ConvertSourceInput): ConvertSourceResult {
	const { file } = input;
	// One line ending and no BOM, so a checkout's line-ending setting cannot
	// change a byte of the output.
	const text = input.text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
	// A fixed virtual name: the real location of the mockup never reaches the
	// compiler, so it cannot reach the output either.
	const source = ts.createSourceFile(
		`/${file}`,
		text,
		ts.ScriptTarget.Latest,
		true,
		file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
	);

	const syntax = syntaxIssues(source, file);
	if (syntax.length > 0) return { body: undefined, issues: syntax };
	if (text.startsWith("#!")) {
		return {
			body: undefined,
			issues: [
				{
					file,
					line: 1,
					message:
						"a #! line is not supported: the generated header must be the first line",
				},
			],
		};
	}

	const issues: PortIssue[] = [];
	const issueAt = (position: number, message: string): void => {
		issues.push({
			file,
			line: source.getLineAndCharacterOfPosition(position).line + 1,
			message,
		});
	};
	const issue = (node: ts.Node, message: string): void =>
		issueAt(node.getStart(source), message);

	const f = ts.factory;
	const H = f.createIdentifier("__h");
	const FRAGMENT = f.createIdentifier("__Fragment");
	let usedJsx = false;

	/** A string literal printed as written, not as `\uXXXX` escapes. */
	const literal = (value: string): ts.StringLiteral =>
		ts.setEmitFlags(f.createStringLiteral(value), ts.EmitFlags.NoAsciiEscaping);

	const used = valueUses(source, valueImportNames(source));

	const reported = new Set<string>();
	const reserved = (node: ts.Node): void => {
		if (
			ts.isIdentifier(node) &&
			RESERVED_IDENTIFIERS.includes(node.text) &&
			!reported.has(node.text)
		) {
			reported.add(node.text);
			issue(
				node,
				`"${node.text}" is reserved for the generated code; rename it`,
			);
		}
		ts.forEachChild(node, reserved);
	};
	reserved(source);

	// ── Module specifiers ────────────────────────────────────────────────────

	const themeFile = moduleCandidates(input.theme).find((candidate) =>
		input.exists(candidate),
	);

	/** The mockup file a relative specifier names, and the specifier to emit. */
	const resolveRelative = (
		node: ts.Node,
		specifier: string,
	): Target | undefined => {
		const directoryOnly = /(?:^|\/)\.{1,2}$|\/$/.test(specifier);
		const trimmed = specifier.replace(/\/+$/, "");
		const base = posix.normalize(posix.join(posix.dirname(file), trimmed));
		if (base === ".." || base.startsWith("../")) {
			issue(node, `import "${specifier}" leaves the mockup source directory`);
			return undefined;
		}
		const root = base === "." ? "" : `${base}/`;

		let candidates: { path: string; emit: string }[];
		const extension = /\.(?:tsx?|jsx?)$/.exec(trimmed)?.[0];
		if (directoryOnly) {
			candidates = ["ts", "tsx"].map((ext) => ({
				path: `${root}index.${ext}`,
				emit: `${trimmed}/index.ts`,
			}));
		} else if (extension !== undefined) {
			const stem = base.slice(0, -extension.length);
			const emit = `${trimmed.slice(0, -extension.length)}.ts`;
			const sources =
				extension === ".js"
					? ["ts", "tsx"]
					: extension === ".jsx"
						? ["tsx"]
						: [extension.slice(1)];
			candidates = sources.map((ext) => ({ path: `${stem}.${ext}`, emit }));
		} else {
			candidates = [
				{ path: `${base}.ts`, emit: `${trimmed}.ts` },
				{ path: `${base}.tsx`, emit: `${trimmed}.ts` },
				{ path: `${root}index.ts`, emit: `${trimmed}/index.ts` },
				{ path: `${root}index.tsx`, emit: `${trimmed}/index.ts` },
			];
		}

		const found = candidates.find((candidate) => input.exists(candidate.path));
		if (found === undefined) {
			issue(
				node,
				`import "${specifier}" does not resolve to a .ts or .tsx file in the mockup source`,
			);
			return undefined;
		}
		if (found.path === themeFile) {
			return {
				specifier: `${RUNTIME_PACKAGE}/theme`,
				names: THEME_NAMES,
				from: "the theme module",
			};
		}
		if (!input.files.has(found.path)) {
			issue(
				node,
				`import "${specifier}" resolves to ${found.path}, which is not in the manifest's "files"`,
			);
			return undefined;
		}
		return { specifier: found.emit };
	};

	/** Where `specifier` points after the port, or `undefined` after an issue. */
	const targetOf = (node: ts.Node, specifier: string): Target | undefined => {
		const rule = Object.hasOwn(OPENTUI_MODULES, specifier)
			? OPENTUI_MODULES[specifier]
			: undefined;
		if (rule !== undefined || specifier === "react") {
			if (input.isDataModule === true) {
				issue(
					node,
					`a data module may not import "${specifier}": it holds design metadata and samples only`,
				);
				return undefined;
			}
		}
		if (rule !== undefined) {
			return {
				specifier: `${RUNTIME_PACKAGE}/${rule.subpath}`,
				names:
					input.isEntry === true
						? [...rule.names, ...rule.entryOnly]
						: rule.names,
				from: specifier,
			};
		}
		if (specifier.startsWith("@opentui/")) {
			issue(node, `unsupported module "${specifier}"`);
			return undefined;
		}
		if (PASSTHROUGH_MODULES.includes(specifier)) return { specifier };
		if (/^\.{1,2}(?:\/|$)/.test(specifier)) {
			return resolveRelative(node, specifier);
		}
		issue(
			node,
			`unsupported module "${specifier}": a mockup may import react, @opentui/react, @opentui/core and files listed in the manifest`,
		);
		return undefined;
	};

	/** Report every imported or re-exported name the target does not offer. */
	const checkNames = (
		node: ts.Node,
		target: Target,
		original: string,
		names: readonly string[] | undefined,
	): void => {
		if (target.names === undefined) return;
		if (names === undefined) {
			issue(
				node,
				`only named imports are supported from ${target.from ?? original}`,
			);
			return;
		}
		const rule = Object.hasOwn(OPENTUI_MODULES, original)
			? OPENTUI_MODULES[original]
			: undefined;
		for (const name of names) {
			if (target.names.includes(name)) continue;
			if (rule?.entryOnly.includes(name) === true) {
				issue(
					node,
					`"${name}" may only be imported by a file listed in the manifest's "entries"`,
				);
			} else {
				issue(
					node,
					`unsupported import "${name}" from ${target.from ?? original}`,
				);
			}
		}
	};

	const importDeclaration = (node: ts.ImportDeclaration): ts.Node => {
		if (!ts.isStringLiteral(node.moduleSpecifier)) return node;
		const original = node.moduleSpecifier.text;
		const target = targetOf(node, original);
		if (target === undefined) return node;

		let clause = node.importClause;
		const bindings = clause?.namedBindings;
		const named =
			bindings !== undefined && ts.isNamedImports(bindings)
				? bindings
				: undefined;
		checkNames(
			node,
			target,
			original,
			clause === undefined || clause.name !== undefined || named === undefined
				? undefined
				: named.elements.map(
						(element) => (element.propertyName ?? element.name).text,
					),
		);
		if (original === "@opentui/core" && named !== undefined) {
			for (const element of named.elements) {
				if (
					(element.propertyName ?? element.name).text === "MouseEvent" &&
					clause?.phaseModifier !== ts.SyntaxKind.TypeKeyword &&
					!element.isTypeOnly &&
					used.has(element.name.text)
				)
					issue(element, '"MouseEvent" is supported as a type only');
			}
		}

		// What a compiling loader elides, a type-stripping loader keeps and then
		// fails to link. Mark it here so both loaders see the same module graph.
		if (
			clause !== undefined &&
			named !== undefined &&
			clause.phaseModifier !== ts.SyntaxKind.TypeKeyword
		) {
			const elements = named.elements.map((element) =>
				element.isTypeOnly || used.has(element.name.text)
					? element
					: f.updateImportSpecifier(
							element,
							true,
							element.propertyName,
							element.name,
						),
			);
			const allTypes =
				elements.length > 0 && elements.every((element) => element.isTypeOnly);
			if (allTypes && clause.name === undefined) {
				// Nothing is left to import at run time: say so with `import type`,
				// which every loader drops whole, instead of an empty import that
				// a type-stripping loader would still evaluate.
				clause = f.updateImportClause(
					clause,
					ts.SyntaxKind.TypeKeyword,
					undefined,
					f.updateNamedImports(
						named,
						elements.map((element) =>
							f.updateImportSpecifier(
								element,
								false,
								element.propertyName,
								element.name,
							),
						),
					),
				);
			} else if (
				elements.some((element, index) => element !== named.elements[index])
			) {
				clause = f.updateImportClause(
					clause,
					clause.phaseModifier,
					clause.name,
					f.updateNamedImports(named, elements),
				);
			}
		}

		return f.updateImportDeclaration(
			node,
			node.modifiers,
			clause,
			target.specifier === original
				? node.moduleSpecifier
				: f.createStringLiteral(target.specifier),
			node.attributes,
		);
	};

	const exportDeclaration = (node: ts.ExportDeclaration): ts.Node => {
		const specifier = node.moduleSpecifier;
		if (specifier === undefined || !ts.isStringLiteral(specifier)) return node;
		const target = targetOf(node, specifier.text);
		if (target === undefined) return node;
		const clause = node.exportClause;
		checkNames(
			node,
			target,
			specifier.text,
			clause !== undefined && ts.isNamedExports(clause)
				? clause.elements.map(
						(element) => (element.propertyName ?? element.name).text,
					)
				: undefined,
		);
		if (
			specifier.text === "@opentui/core" &&
			!node.isTypeOnly &&
			clause !== undefined &&
			ts.isNamedExports(clause)
		) {
			for (const element of clause.elements) {
				if (
					(element.propertyName ?? element.name).text === "MouseEvent" &&
					!element.isTypeOnly
				) {
					issue(element, '"MouseEvent" is supported as a type only');
				}
			}
		}
		return f.updateExportDeclaration(
			node,
			node.modifiers,
			node.isTypeOnly,
			node.exportClause,
			target.specifier === specifier.text
				? specifier
				: f.createStringLiteral(target.specifier),
			node.attributes,
		);
	};

	const importType = (node: ts.ImportTypeNode): ts.Node => {
		const argument = node.argument;
		if (
			!ts.isLiteralTypeNode(argument) ||
			!ts.isStringLiteral(argument.literal)
		) {
			return ts.visitEachChild(node, visit, undefined);
		}
		const original = argument.literal.text;
		const target = targetOf(node, original);
		if (target === undefined) return node;
		if (target.names !== undefined) {
			issue(
				node,
				`import("${original}") as a type is not supported; use a named import`,
			);
			return node;
		}
		return f.updateImportTypeNode(
			node,
			target.specifier === original
				? argument
				: f.createLiteralTypeNode(f.createStringLiteral(target.specifier)),
			node.attributes,
			node.qualifier,
			ts.visitNodes(node.typeArguments, visit, ts.isTypeNode),
			node.isTypeOf,
		);
	};

	// ── JSX ──────────────────────────────────────────────────────────────────

	const expression = (node: ts.Expression): ts.Expression =>
		ts.visitNode(node, visit, ts.isExpression);

	/**
	 * Check the props an object spread can add to an intrinsic. Only shapes that
	 * can be read off the source are accepted, so no prop reaches the runtime
	 * without having been checked.
	 */
	const checkSpread = (
		node: ts.Expression,
		tag: string,
		allowed: readonly string[],
	): void => {
		if (ts.isParenthesizedExpression(node)) {
			checkSpread(node.expression, tag, allowed);
		} else if (ts.isConditionalExpression(node)) {
			checkSpread(node.whenTrue, tag, allowed);
			checkSpread(node.whenFalse, tag, allowed);
		} else if (
			ts.isBinaryExpression(node) &&
			(node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
				node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
				node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
		) {
			if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) {
				checkSpread(node.left, tag, allowed);
			}
			checkSpread(node.right, tag, allowed);
		} else if (ts.isObjectLiteralExpression(node)) {
			for (const property of node.properties) {
				const name =
					(ts.isPropertyAssignment(property) ||
						ts.isShorthandPropertyAssignment(property)) &&
					(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
						? property.name.text
						: undefined;
				if (name === undefined) {
					issue(
						property,
						`a spread on <${tag}> may only hold plainly named props`,
					);
				} else if (!allowed.includes(name)) {
					issue(property, `unsupported <${tag}> prop "${name}"`);
				}
			}
		} else if (
			node.kind !== ts.SyntaxKind.NullKeyword &&
			!(ts.isIdentifier(node) && node.text === "undefined")
		) {
			issue(
				node,
				`a spread on <${tag}> must be an object literal, or a conditional between object literals, so its props can be checked`,
			);
		}
	};

	const attributes = (
		node: ts.JsxAttributes,
		intrinsic: string | undefined,
	): { members: ts.ObjectLiteralElementLike[]; hasChildren: boolean } => {
		const allowed =
			intrinsic === undefined ? undefined : intrinsicProps(intrinsic);
		const members: ts.ObjectLiteralElementLike[] = [];
		let hasChildren = false;
		for (const attribute of node.properties) {
			if (ts.isJsxSpreadAttribute(attribute)) {
				if (intrinsic !== undefined && allowed !== undefined) {
					checkSpread(attribute.expression, intrinsic, allowed);
				}
				members.push(
					f.createSpreadAssignment(expression(attribute.expression)),
				);
				continue;
			}
			if (!ts.isIdentifier(attribute.name)) {
				issue(attribute, "namespaced JSX attribute names are not supported");
				continue;
			}
			const name = attribute.name.text;
			if (name === "children") hasChildren = true;
			if (allowed !== undefined && !allowed.includes(name)) {
				issue(attribute, `unsupported <${intrinsic}> prop "${name}"`);
			}

			const initializer = attribute.initializer;
			let value: ts.Expression;
			if (initializer === undefined) {
				value = f.createTrue();
			} else if (ts.isStringLiteral(initializer)) {
				// TypeScript and Babel disagree about a line break inside a JSX
				// string, and both decode entities. Neither is worth a guess.
				if (initializer.text.includes("\n")) {
					issue(initializer, "a JSX string attribute may not span lines");
				}
				const entity = findEntity(initializer.text);
				if (entity !== -1) {
					issue(
						initializer,
						`HTML entity in a JSX string attribute is not supported; write {"…"} with the character itself`,
					);
				}
				value = literal(initializer.text);
			} else if (ts.isJsxExpression(initializer)) {
				if (initializer.expression === undefined) {
					issue(attribute, `the "${name}" attribute has an empty expression`);
					continue;
				}
				value = expression(initializer.expression);
			} else {
				value = expression(initializer);
			}
			members.push(
				f.createPropertyAssignment(
					/^[A-Za-z_$][\w$]*$/.test(name) ? name : literal(name),
					value,
				),
			);
		}
		return { members, hasChildren };
	};

	const children = (nodes: ts.NodeArray<ts.JsxChild>): ts.Expression[] => {
		const out: ts.Expression[] = [];
		for (const child of nodes) {
			if (ts.isJsxText(child)) {
				const entity = findEntity(child.text);
				if (entity !== -1) {
					issueAt(
						child.pos + entity,
						`HTML entity in JSX text is not supported; write {"…"} with the character itself`,
					);
				}
				const cleaned = cleanJsxText(child.text);
				if (cleaned !== undefined) out.push(literal(cleaned));
			} else if (ts.isJsxExpression(child)) {
				if (child.dotDotDotToken !== undefined) {
					issue(child, "spread children are not supported");
				} else if (child.expression !== undefined) {
					out.push(expression(child.expression));
				}
			} else {
				out.push(expression(child));
			}
		}
		return out;
	};

	const element = (
		opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
		childNodes: ts.NodeArray<ts.JsxChild> | undefined,
	): ts.Expression => {
		if (opening.typeArguments !== undefined) {
			issue(opening, "type arguments on a JSX element are not supported");
		}
		const tagName = opening.tagName;
		let tag: ts.Expression;
		let intrinsic: string | undefined;
		if (ts.isJsxNamespacedName(tagName)) {
			issue(tagName, "namespaced JSX tags are not supported");
			tag = f.createNull();
		} else if (
			ts.isIdentifier(tagName) &&
			(/^[a-z]/.test(tagName.text) || tagName.text.includes("-"))
		) {
			intrinsic = tagName.text;
			if (!INTRINSICS.includes(intrinsic)) {
				issue(tagName, `unsupported intrinsic <${intrinsic}>`);
			}
			tag = literal(intrinsic);
		} else {
			tag = tagName;
		}

		const { members, hasChildren } = attributes(opening.attributes, intrinsic);
		const kids = childNodes === undefined ? [] : children(childNodes);
		if (intrinsic === undefined && kids.length > 0) {
			if (hasChildren) {
				issue(
					opening,
					'the element has both a "children" attribute and JSX children',
				);
			} else if (members.length > 0) {
				// `createElement` replaces `props.children` with the arguments
				// that follow, so this entry never reaches the component. It is
				// here for the type checker: without it a component whose props
				// require `children` rejects the call.
				members.push(
					f.createPropertyAssignment(
						"children",
						f.createAsExpression(
							f.createIdentifier("undefined"),
							f.createKeywordTypeNode(ts.SyntaxKind.NeverKeyword),
						),
					),
				);
			}
		}
		return f.createCallExpression(H, undefined, [
			tag,
			members.length > 0
				? f.createObjectLiteralExpression(members, false)
				: f.createNull(),
			...kids,
		]);
	};

	const jsx = (node: JsxNode): ts.Expression => {
		usedJsx = true;
		if (ts.isJsxFragment(node)) {
			return f.createCallExpression(H, undefined, [
				FRAGMENT,
				f.createNull(),
				...children(node.children),
			]);
		}
		return ts.isJsxElement(node)
			? element(node.openingElement, node.children)
			: element(node, undefined);
	};

	// ── Everything else ──────────────────────────────────────────────────────

	/** Inside a `declare`: nothing there exists at run time, so nothing to erase. */
	const ambient = (node: ts.Node): boolean => {
		for (
			let current: ts.Node | undefined = node;
			current !== undefined;
			current = current.parent
		) {
			if (
				ts.canHaveModifiers(current) &&
				ts
					.getModifiers(current)
					?.some((modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword)
			) {
				return true;
			}
		}
		return false;
	};

	/** Syntax a type stripper cannot erase, so Node could not load the output. */
	const checkErasable = (node: ts.Node): void => {
		if (ts.isEnumDeclaration(node) && !ambient(node)) {
			issue(
				node,
				"enum is not erasable syntax; use a const object or a union type",
			);
		} else if (ts.isModuleDeclaration(node) && !ambient(node)) {
			issue(node, "namespace is not erasable syntax");
		} else if (
			ts.isParameter(node) &&
			ts.isParameterPropertyDeclaration(node, node.parent)
		) {
			issue(
				node,
				"parameter properties are not erasable syntax; declare the field and assign it",
			);
		} else if (ts.isImportEqualsDeclaration(node)) {
			issue(node, '"import =" is not erasable syntax; use an import statement');
		} else if (ts.isExportAssignment(node) && node.isExportEquals === true) {
			issue(node, '"export =" is not erasable syntax; use an export statement');
		} else if (ts.isTypeAssertionExpression(node)) {
			issue(node, '"<T>value" is not erasable syntax; write "value as T"');
		} else if (
			ts.canHaveDecorators(node) &&
			(ts.getDecorators(node)?.length ?? 0) > 0
		) {
			issue(node, "decorators are not supported");
		}
	};

	function visit(node: ts.Node): ts.Node {
		if (isJsxNode(node)) return jsx(node);
		// `return (<box/>)`: the parentheses only ever grouped the JSX.
		if (ts.isParenthesizedExpression(node) && isJsxNode(node.expression)) {
			return jsx(node.expression);
		}
		if (ts.isImportDeclaration(node)) return importDeclaration(node);
		if (ts.isExportDeclaration(node)) return exportDeclaration(node);
		if (ts.isImportTypeNode(node)) return importType(node);
		if (
			ts.isCallExpression(node) &&
			node.expression.kind === ts.SyntaxKind.ImportKeyword
		) {
			issue(node, "dynamic import() is not supported; use an import statement");
		}
		checkErasable(node);
		return ts.visitEachChild(node, visit, undefined);
	}

	let output = ts.visitEachChild(source, visit, undefined);
	if (issues.length > 0) {
		issues.sort((left, right) => left.line - right.line);
		return { body: undefined, issues };
	}

	if (usedJsx) {
		const reactImport = f.createImportDeclaration(
			undefined,
			f.createImportClause(
				undefined,
				undefined,
				f.createNamedImports([
					f.createImportSpecifier(
						false,
						f.createIdentifier("createElement"),
						H,
					),
					f.createImportSpecifier(
						false,
						f.createIdentifier("Fragment"),
						FRAGMENT,
					),
				]),
			),
			f.createStringLiteral("react"),
		);
		output = f.updateSourceFile(output, [reactImport, ...output.statements]);
	}

	const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
	const body = printer.printFile(output);

	// The printer is trusted but checked: the body must parse as plain
	// TypeScript, with no JSX left in it, before anyone is handed it.
	const printed = ts.createSourceFile(
		`/${file.replace(/\.tsx$/, ".ts")}`,
		body,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS,
	);
	const [broken] = syntaxIssues(printed, file);
	if (broken !== undefined) {
		return {
			body: undefined,
			issues: [
				{
					file,
					line: 0,
					message: `was converted to code that does not parse (generated line ${broken.line}: ${broken.message}); this is a fault in the converter, not in the mockup`,
				},
			],
		};
	}
	return { body, issues: [] };
}
