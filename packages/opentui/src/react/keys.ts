/**
 * Terminal input as pi-tui delivers it, in the `KeyEvent` shape OpenTUI handlers expect.
 *
 * Contract:
 * - `toKeyEvent` never throws and always returns an event. Data pi-tui cannot name comes back
 *   with `name: ""` and the data in `sequence`, which is what OpenTUI does for a paste.
 * - Names follow OpenTUI where pi-tui differs: `enter` is `return`, `pageUp` is `pageup`,
 *   `pageDown` is `pagedown`. An uppercase letter is its lowercase name with `shift` set.
 *   A single printable character pi-tui has no id for (anything outside ASCII) is named
 *   after itself, as OpenTUI names it.
 * - `sequence` is the text the key produced. Under the Kitty keyboard protocol a printable
 *   key arrives as a CSI-u escape, so `sequence` is the decoded character and `raw` keeps
 *   the escape. Handlers that test `key.sequence === "q"` or type `key.sequence` into a
 *   field therefore work in both protocols.
 * - Alt sets both `meta` and `option`. OpenTUI sets `option` only for CSI-encoded Alt; no
 *   converted mockup reads `option`, so the simpler rule stands.
 * - `"\n"` is `return`, because pi-tui reads it as Enter. OpenTUI names it `linefeed`.
 */
import { decodeKittyPrintable, parseKey } from "@earendil-works/pi-tui";

/** One key press, shaped like OpenTUI's `KeyEvent`. */
export interface KeyEvent {
	/** OpenTUI's key name (`"return"`, `"up"`, `"a"`), or `""` when the data has no name. */
	name: string;
	ctrl: boolean;
	meta: boolean;
	shift: boolean;
	option: boolean;
	/** The text the key produced, or the raw data when it produced none. */
	sequence: string;
	/** The data exactly as the terminal sent it. */
	raw: string;
	eventType: "press";
}

/** pi-tui key names that OpenTUI spells differently. */
const OPENTUI_NAMES: Readonly<Record<string, string>> = Object.freeze({
	enter: "return",
	pageUp: "pageup",
	pageDown: "pagedown",
});

/**
 * Split a pi-tui key id such as `ctrl+shift+p` into modifiers and key. The key may itself
 * be `+`, so the id cannot simply be split on that character.
 */
function splitKeyId(id: string): { modifiers: string[]; key: string } {
	const key = id.endsWith("+") ? "+" : id.slice(id.lastIndexOf("+") + 1);
	const prefix = id.slice(0, id.length - key.length);
	return { modifiers: prefix.split("+").filter(Boolean), key };
}

/** Whether `text` is one printable character: a single code point outside the control ranges. */
function isSinglePrintable(text: string): boolean {
	const codePoint = text.codePointAt(0);
	if (codePoint === undefined) return false;
	if (String.fromCodePoint(codePoint).length !== text.length) return false;
	return codePoint >= 0x20 && (codePoint < 0x7f || codePoint > 0x9f);
}

/** Translate one key sequence, already split the way pi-tui delivers input, into a `KeyEvent`. */
export function toKeyEvent(data: string): KeyEvent {
	const text = decodeKittyPrintable(data) ?? data;
	const event: KeyEvent = {
		name: "",
		ctrl: false,
		meta: false,
		shift: false,
		option: false,
		sequence: text,
		raw: data,
		eventType: "press",
	};

	let name: string;
	const id = parseKey(data);
	if (id === undefined) {
		// pi-tui names ASCII keys only. OpenTUI names any single printable character after itself.
		if (!isSinglePrintable(text)) return event;
		name = text;
	} else {
		const { modifiers, key } = splitKeyId(id);
		for (const modifier of modifiers) {
			if (modifier === "ctrl") event.ctrl = true;
			else if (modifier === "shift") event.shift = true;
			else if (modifier === "alt") {
				event.meta = true;
				event.option = true;
			}
		}
		name = key;
	}

	const lower = name.toLowerCase();
	if (isSinglePrintable(name) && lower !== name && isSinglePrintable(lower)) {
		event.shift = true;
		name = lower;
	}
	event.name = OPENTUI_NAMES[name] ?? name;
	return event;
}
