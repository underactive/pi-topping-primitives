// A stand-in for the runtime package's declarations, following the shared
// contract. The source tests typecheck generated code against it because the
// real declarations are build output, and source tests run before any build.
// The compiled-condition tests use the real ones.
declare module "@underactive/pi-topping-opentui/theme" {
	export type PaletteKey =
		| "backdrop"
		| "panel"
		| "button"
		| "selection"
		| "selectionDim"
		| "border"
		| "borderFocus"
		| "text"
		| "textDim"
		| "muted"
		| "offChip"
		| "accent"
		| "cyan"
		| "green"
		| "yellow"
		| "red"
		| "magenta"
		| "ink";
	export const theme: Record<PaletteKey, string>;
	export const MOCKUP_PALETTE: Record<PaletteKey, string>;
}

declare module "@underactive/pi-topping-opentui/core" {
	export const TextAttributes: {
		readonly NONE: 0;
		readonly BOLD: 1;
		readonly DIM: 2;
		readonly ITALIC: 4;
		readonly UNDERLINE: 8;
		readonly BLINK: 16;
		readonly INVERSE: 32;
		readonly HIDDEN: 64;
		readonly STRIKETHROUGH: 128;
	};
	export interface CliRenderer {
		destroy(): void;
		readonly closed: Promise<void>;
	}
	export interface MouseEvent {
		readonly type: "down" | "scroll";
		readonly button: number;
		readonly x: number;
		readonly y: number;
		readonly currentTarget: { readonly x: number; readonly y: number } | null;
		readonly modifiers: {
			readonly shift: boolean;
			readonly alt: boolean;
			readonly ctrl: boolean;
		};
		readonly scroll?: {
			readonly direction: "up" | "down";
			readonly delta: number;
		};
		stopPropagation(): void;
	}
}

declare module "@underactive/pi-topping-opentui/react" {
	import type { CliRenderer } from "@underactive/pi-topping-opentui/core";
	export interface KeyEvent {
		name: string;
		ctrl: boolean;
		meta: boolean;
		shift: boolean;
		option: boolean;
		sequence: string;
		raw: string;
		eventType: "press";
	}
	export function useKeyboard(handler: (key: KeyEvent) => void): void;
	export function useTerminalDimensions(): { width: number; height: number };
	export function useRenderer(): CliRenderer;
}
