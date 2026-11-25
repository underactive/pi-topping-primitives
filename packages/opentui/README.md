# @underactive/pi-topping-opentui

A library, not an extension.

Runs React components written for [OpenTUI](https://github.com/anomalyco/opentui) (`<box>`, `<text>`, `useKeyboard`) inside pi's terminal UI. OpenTUI itself needs `node:ffi` and so cannot load in pi on Node 22 or 24; this package is a small stand-in for the part of it the pi-topping dialogs use: a React reconciler, Yoga layout and a cell painter that produce the lines a pi-tui component returns.

It exists for one workflow. The dialogs are designed as OpenTUI mockups, a converter (`@underactive/pi-topping-opentui-tools`) rewrites them to plain `createElement` calls that import from this package, and a parity check compares what this package paints against frames captured from real OpenTUI, cell for cell. It is not a general OpenTUI replacement.

## Install

A topping takes it as a runtime dependency:

```sh
npm install @underactive/pi-topping-opentui@^0.14.4
```

It brings `react`, `react-reconciler` and `yoga-layout` with it, pinned exactly: about 2.8 MB on disk, JavaScript and WebAssembly with no native code. The converted components import `react` themselves and must get the same copy this package uses, so the topping should not declare its own `react` in a different version. A topping that type-checks its converted components also needs `@types/react` among its `devDependencies`; this package does not bring type packages along.

## Exported subpaths

`./react`, `./core`, `./host` and `./theme`; there is no root `"."` export. The first, second and fourth are what converted code imports in place of `@opentui/react`, `@opentui/core` and the mockup repo's `theme` module. `./host` is what the topping's own code calls.

## Showing a dialog

```ts
import { showOpenTuiDialog } from "@underactive/pi-topping-opentui/host";
import { createElement } from "react";
import { SettingsDialog } from "./ui/generated/settings-dialog.ts";

const result = await showOpenTuiDialog<Result>(
	ctx,
	(done) => createElement(SettingsDialog, { initial, onDone: done }),
	{ title: "Settings", width: 104, maxHeight: 0.85, fallback: { applied: false } },
);
```

| Option | Meaning |
| --- | --- |
| `title` | Reported to pi as the question the session is blocked on (OSC 7501), like `showMenu`. Not drawn; the dialog draws its own title |
| `width` | Overlay width in columns. pi narrows it on a narrower terminal, and the dialog is told the real width |
| `maxHeight` | The most of the terminal's height the dialog may take, as a fraction: `0.85` is 85%. Clamped to 0.01 through 1 |
| `fallback` | The result outside TUI mode, and when a component closes the dialog with `useRenderer().destroy()` |
| `onError` | Optional. Sees every error React reports (see below) |

How the overlay behaves:

- Outside TUI mode the promise resolves with `fallback` at once and `build` is never called.
- `useTerminalDimensions()` reports the overlay, not the terminal: `{ width: overlay width, height: terminal rows x maxHeight }`. A dialog that windows its rows by that height always fits.
- The dialog is as tall as its content, up to that height, and every line is exactly the overlay's width. Content taller than the budget keeps its natural layout and loses its bottom rows, as an overlay that is too tall does in pi; nothing is squeezed to fit.
- `done(result)` resolves the promise. An error no error boundary took, or a key handler that throws, closes the overlay and rejects the promise with that error.
- Closing the overlay unmounts the tree, which runs effect cleanups: a component's timers stop with its dialog.
- A pi theme change re-resolves the palette on the next frame.

## Mounting without an overlay

`mountOpenTui(element, options)` is the layer below, for the parity check and for anything that is not a modal dialog.

```ts
const mounted = mountOpenTui(element, { width: 104, height: 31, theme: MOCKUP_PALETTE, onCommit });
mounted.input("\x1b[B");   // one key sequence, as pi-tui delivers it
mounted.lines();           // ANSI lines, each exactly `width` columns
mounted.cells();           // [row][column] of { ch, fg?, bg?, attrs }
mounted.unmount();
```

| Option | Meaning |
| --- | --- |
| `width`, `height` | The frame, and what `useTerminalDimensions()` reports |
| `theme` | What the palette's sentinels resolve to: `MOCKUP_PALETTE` or a `resolveTheme()` result |
| `onCommit` | Called after every React commit. Can run before `mountOpenTui` has returned; must not throw |
| `onExit` | Called once when a component calls `useRenderer().destroy()` |
| `onError` | Receives every error React reports, with `{ kind, componentStack }` |
| `fitContent` | Make the frame as tall as its content instead of `height` rows, never taller than `height`. Taller content is cut at the bottom, not squeezed |

| Method | Meaning |
| --- | --- |
| `lines()` | The frame as ANSI lines for `Component.render()` |
| `cells()` | The frame as cells, colours resolved through the theme: lowercase hex, or `ansi:<index>` where a pi theme names a palette colour. A wide glyph is its cell followed by one with `ch: ""` |
| `charFrame()` | The characters only, rows joined with a line break |
| `input(data)` | Deliver one key sequence to every `useKeyboard` handler |
| `resize(width, height)` | Change the frame; the tree re-renders with the new size at once |
| `setTheme(theme)` | Paint with another theme from the next frame on |
| `unmount()` | Tear the tree down synchronously; safe to call twice |

The first render is synchronous: when `mountOpenTui` returns, the frame is complete and keyboard handlers are subscribed. Later updates are scheduled by React and land a moment later; `onCommit` says when.

### Errors

Under pi anything written to the console lands in the middle of the screen, so this package writes nothing there, and React's own error loggers are replaced.

- `onError(error, { kind: "uncaught" })`: no error boundary took the error and React has unmounted the tree. `showOpenTuiDialog` rejects its promise with it.
- `kind: "caught"`: a boundary in the tree handled it. `kind: "recoverable"`: React rendered again and succeeded. Both are informational.
- Without `onError`, an uncaught error is thrown from the next `lines()`, `cells()` or `charFrame()` call, so a broken component cannot pass for a blank frame.
- A key handler that throws does so out of `input()`.
- React's development build still prints its usual warnings (a missing `key`, for instance) with `console.error`. Those are bugs in the component, and the mockup shows the same warning under OpenTUI.

## Hooks and key events

`./react` exports `useKeyboard(handler)`, `useTerminalDimensions()`, `useRenderer()`, `toKeyEvent(data)`, the `KeyEvent` type and `HostContext`.

`toKeyEvent` turns pi-tui's input into OpenTUI's `KeyEvent`. Names follow OpenTUI: `return`, `escape`, `pageup`, `pagedown`, `space`, `tab`, arrow names, and the character itself for a printable key. An uppercase letter is its lowercase name with `shift` set. `sequence` is the text the key produced, also under the Kitty keyboard protocol, where the key arrives as an escape (kept in `raw`). Data with no name, a paste for instance, comes back with `name: ""`.

Differences from OpenTUI's parser, all by design: `"\n"` is `return`; Alt always sets both `meta` and `option`; a shifted symbol under the Kitty protocol is named after the symbol it produced (`+`, not `=` with `shift`).

## Theme

Converted components import `theme` from `./theme`. It has seventy keys: the mockup's own eighteen, then every theme token of pi 1.5.2 that is not already one of them (`mdHeading`, `borderMuted`, `toolPendingBg`, `syntaxKeyword`, `thinkingHigh`, `bashMode` and the rest), named as pi names them. Its values are not colours but sentinels (`"pi:accent"`), resolved when a frame is painted, through the theme the tree was mounted with:

- `MOCKUP_PALETTE` is the mockup's hex as its goldens are recorded: Tokyo Night for the mockup's own colours, and pi's built-in dark theme for the colours the mockup reads from pi and for every pi-named key. Parity runs mount with it, so the goldens stay exact. The mockup repository records its goldens with pi's dark theme selected, whatever this machine's pi settings say.
- `resolveTheme(piTheme)` maps every key onto the running pi theme. `showOpenTuiDialog` does this for you.

A literal hex string a mockup passes directly paints as that hex under every theme.

| Mockup key | pi theme |
| --- | --- |
| `accent` | `accent` |
| `borderFocus`, `border` | `mdHeading`, `borderMuted` |
| `text`, `textDim`, `muted` | `text`, `muted`, `dim` |
| `green`, `yellow`, `red` | `success`, `warning`, `error` |
| `cyan`, `magenta` | `mdLink`, `mdCode` |
| `selection`, `button` | `selectedBg` |
| `selectionDim` | `toolPendingBg` |
| `offChip` | `dim` |
| `panel` | `toolPendingBg` darkened by 20%; falls back to `#2b2d30` when pi supplies no RGB value |
| `backdrop` | the terminal's default: no colour, but still covers what is under it |
| `ink` | reverse video: on a chip of colour X the cell is painted with SGR 7 and foreground X |
| any pi token name not above, such as `mdHeading` or `toolSuccessBg` | that token |

Four pi token names are also mockup keys and keep the mockup's meaning: `accent`, `text` and `border` (pi's `borderMuted`), and `muted`, which is pi's `dim`. pi's own `muted` is the mockup's `textDim`, and pi's `border` token is not reachable by name. On a pi older than the token (the scrollbar and search-match tokens are recent), a key resolves to the terminal's default colour.

The table lives in `src/theme/map.ts`, with the reasons, and that file is the one place to change it.

A token is painted the way pi paints it, which is not always a colour. pi's default theme is generated from what the terminal reports. On a terminal that reports nothing (inside tmux, for instance) it uses the terminal's own foreground for text, SGR 2 for the quieter tones, no panel backgrounds and palette indexes for the hues, so it fits any background. `resolveTheme` reads the escape sequences pi itself opens each token with (`theme.getFgAnsi()`, `theme.getBgAnsi()`) and resolves to the same thing: `TERMINAL_DEFAULT`, `ansi:<index>`, hex, each optionally `+faint`. `theme.colors` is only the fallback, because for those tokens it holds a guess (black for a default background), and a wrong guess is unreadable.

On such a terminal a selected row therefore has no background. The mockups mark it with `▸` and bold as well, which is what stays visible; chips drawn with `ink` stay solid, since reverse video needs no colour.

Colours are written with pi-tui's `foregroundAnsi` and `backgroundAnsi` in the theme's colour mode, so a 256-colour terminal gets palette indexes.

## What is supported

Two intrinsics, `<box>` and `<text>`, and these props:

- `<box>`: `width`, `height`, `minWidth`, `minHeight`, `maxWidth`, `maxHeight`, `flexDirection`, `flexGrow`, `flexShrink`, `justifyContent`, `alignItems`, `alignSelf`, `padding` and its four sides, `backgroundColor`, `border`, `borderStyle` (`single`, `rounded`, `double`, `heavy`), `borderColor`, `title`, `position`, `top`, `left`, `right`, `bottom`, `zIndex`, `overflow`.
- `<text>`: `fg`, `bg`, `attributes` (the `TextAttributes` bits from `./core`).

Colours are `#rgb` or `#rrggbb`, a palette sentinel, or `"transparent"`. Anything else, a CSS colour name for instance, is not written to the terminal.

Layout follows OpenTUI's defaults: `flexGrow` 0; `flexShrink` 0 when `width` or `height` is a number and 1 otherwise; Yoga's defaults for the rest.

A `<text>` that is too wide wraps by OpenTUI 0.8.3's word-wrap rule:

- A line may break after whitespace, after any of `- / \ . , ; : ! ? ( ) [ ] { }`, where an ASCII word character meets a CJK one, and between two CJK characters.
- A word that fits in what is left of the line goes there. One that does not starts the next line, and one wider than a whole line is cut at the column limit.
- Whitespace that would pass the edge ends the line and is left out, with the rest of its run. It never starts a line and never adds one, so `"not active "` in ten columns is the single line `not active`.
- Whitespace before a line's first word is indentation. It is content, and it wraps.

## Known differences from OpenTUI

These are checked against OpenTUI 0.8.3; `tests/fixtures/opentui-golden.json` holds the frames.

- A `<text>` does not grow when it wraps. It is as tall as its own line breaks make it, and it shows that many of its wrapped lines. Inside a row of fixed height, which is how the mockups draw every line, a text that is too wide shrinks and shows its first wrapped line, exactly as in OpenTUI. In a row without a height, or directly in a column that is too narrow, OpenTUI measures the text by its wrapped lines, makes it that tall and pushes its neighbours down; here it stays as tall as it was. Give rows a height.
- A string outside a `<text>` is ignored. OpenTUI throws.
- `border` is all four sides or none.
- Control characters in text and titles are painted as spaces. A tab in a text is two spaces, the two columns OpenTUI gives it; OpenTUI leaves out a whole tab that would pass the edge of a wrapped line, and here its first column can stay.
- Glyph widths are pi-tui's, so that a line is as wide as pi-tui will assume. They agree with OpenTUI's for every glyph the mockups use. The soft hyphen (U+00AD) is one known exception: no column here, one in OpenTUI.

## Tests

- `tests/*.test.ts` run under `test:src` with the resolve hook. The glob is single-level: new source tests go directly in `tests/`, helpers next to them as `*-harness.ts`.
- `tests/host-golden.test.ts` compares the renderer with real OpenTUI for a set of tiny trees. `tests/fixtures/capture-opentui.mjs` regenerates the fixture; it needs bun and the mockup repo's `node_modules`, and is not run by the tests.
- `tests/host-wrap.test.ts` compares word wrap with real OpenTUI for the texts in `tests/fixtures/opentui-wrap.json`: hand-picked cases and a few hundred random strings, each with the rows OpenTUI made of it. `tests/fixtures/capture-opentui-wrap.mjs` regenerates that fixture the same way.
- `tests/exports/entries.test.ts` runs under `test:exports` with `-C compiled`, reads `dist/` and does not build it. The package `test` script builds first.
