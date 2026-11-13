/**
 * JSX text handling. The whitespace rule is Babel's
 * `cleanJSXElementLiteralChild`, which React's classic runtime and TypeScript's
 * own JSX emit both follow, so a converted element gets the children a JSX
 * compiler would have given it.
 */

/** `&amp;`, `&#39;`, `&#x27;`: text a JSX compiler would decode. */
const ENTITY = /&(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);/;

/** Index of the first HTML entity in `text`, or -1. */
export function findEntity(text: string): number {
	return ENTITY.exec(text)?.index ?? -1;
}

/**
 * The string a JSX compiler passes for one run of JSX text, or `undefined`
 * when the run is only layout.
 *
 * Lines are trimmed where they touch a line break, lines left empty are
 * dropped, and the remaining lines are joined with one space. Whitespace that
 * shares a line with text or an expression is content and is kept.
 */
export function cleanJsxText(text: string): string | undefined {
	const lines = text.split(/\r\n|\n|\r/);
	let lastNonEmpty = 0;
	lines.forEach((line, index) => {
		if (/[^ \t]/.test(line)) lastNonEmpty = index;
	});

	let cleaned = "";
	lines.forEach((line, index) => {
		let trimmed = line.replace(/\t/g, " ");
		if (index !== 0) trimmed = trimmed.replace(/^ +/, "");
		if (index !== lines.length - 1) trimmed = trimmed.replace(/ +$/, "");
		if (trimmed === "") return;
		cleaned += index === lastNonEmpty ? trimmed : `${trimmed} `;
	});
	return cleaned === "" ? undefined : cleaned;
}
