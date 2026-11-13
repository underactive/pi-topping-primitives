/**
 * `@underactive/pi-topping-opentui/host`: what an extension uses to put a converted mockup
 * on screen. `showOpenTuiDialog` for a modal overlay, `mountOpenTui` for anything else.
 */
export {
	type DialogHost,
	type OpenTuiDialogOptions,
	showOpenTuiDialog,
} from "./dialog.js";
export {
	type Mounted,
	type MountOptions,
	mountOpenTui,
	type OpenTuiErrorInfo,
} from "./mount.js";
export type { Cell } from "./paint.js";
