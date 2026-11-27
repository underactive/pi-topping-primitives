# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.15.0] - 2026-11-27

### Added

- Mouse press and wheel dispatch for converted `<box>` and `<text>` components through `Mounted.handleMouse()` and `showOpenTuiDialog`, with last-published hit geometry, bubbling, terminal-absolute positions, synchronous updates and modal wheel consumption. `./core` supplies the common type-only `MouseEvent` surface.

## [0.14.4] - 2026-11-25

### Changed

- Version moves to 0.14.4 in lockstep with the workspace; no source or API change.

## [0.14.3] - 2026-11-17

### Fixed

- Dialog panels now use pi's `toolPendingBg` darkened by 20% instead of the terminal default, which let the transcript background show through. When pi provides no RGB value to darken, the panel uses the `#2b2d30` fallback.

## [0.14.2] - 2026-11-16

### Fixed

- A burst of keys no longer loses all but the last. `Mounted.input()` (and so a `showOpenTuiDialog` overlay) runs a key's `useKeyboard` handlers at React's discrete priority and commits their update, effects included, before it returns. pi-tui delivers a paste, fast typing or input over a slow link to `input()` back to back in one task; until now every key's handler saw the render from before the burst, so a filter written as `setFilter(filter + typed)` kept only the last character. What handlers set before one throws is committed too. Timers, promises and effects are scheduled as before. OpenTUI itself still drops keys in a burst, so a mockup run under bun can differ from pi here; the parity goldens, which send one key per step, are unaffected.

## [0.14.1] - 2026-11-13

### Added

- `./theme`: every pi theme token is a palette key. `theme`, `PALETTE_KEYS`, `THEME_MAP` and `MOCKUP_PALETTE` grow from the mockup's eighteen keys to seventy: the eighteen, then the 52 tokens of pi 1.5.2 that are not among them (`borderAccent`, `borderMuted`, `mdHeading`, `toolPendingBg`, `toolSuccessBg`, `toolErrorBg`, the `md*`, `syntax*`, `thinking*` and `toolDiff*` tokens, `bashMode` and the rest), each drawn with the pi token of its name. A mockup can now name any pi colour, and a converted mockup that does (`theme.mdHeading`) typechecks. `accent`, `border`, `muted` and `text` keep the mockup's meaning; see the README's table. On a pi older than a token, its key paints in the terminal's default colour.

### Changed

- `border` is drawn with pi's `borderMuted` (was `border`), and `borderFocus` with `mdHeading` (was `borderAccent`), the tokens the mockup repository's `src/theme.ts` now reads for them. Every dialog's unfocused borders and focused frames change colour in pi.
- `MOCKUP_PALETTE` follows the mockup's `src/theme.ts` as its goldens are now recorded, with pi's dark theme selected: `panel` is `#1a1c1d` (pi's `toolPendingBg` at half brightness; was `#1a1b26`), `border` `#768186` (was `#3b4261`) and `borderFocus` `#cd9a22` (was `#7aa2f7`). The pi-named keys hold pi's dark theme. Goldens recorded before this change no longer match and have to be recorded again. In pi, `panel` stays the terminal's default.

## [0.14.0] - 2026-11-12

### Added

- First release, at the workspace's lockstep version. Runs React components written for OpenTUI (`<box>`, `<text>`, `useKeyboard`) inside pi through a React reconciler, Yoga layout and a cell painter, with `react` 19.3.1, `react-reconciler` 0.33.0 and `yoga-layout` 3.2.1 as exact dependencies and no native code.
- `./host`: `showOpenTuiDialog(ctx, build, { title, width, maxHeight, fallback, onError? })` shows a tree as a modal pi overlay. It reports the title as OSC 7501 question-blocked status like `showMenu`, sizes the overlay to the dialog (as tall as its content, at most `maxHeight` of the terminal's rows, every line exactly the overlay's width), resolves with `fallback` outside TUI mode, rejects when React reports an uncaught error, and unmounts the tree when pi disposes the component. `mountOpenTui(element, { width, height, theme, onCommit?, onExit?, onError?, fitContent? })` is the layer below and returns `lines()`, `cells()`, `charFrame()`, `input()`, `resize()`, `setTheme()` and `unmount()`. Errors are routed to `onError` and never to the console.
- `./react`: `useKeyboard`, `useTerminalDimensions`, `useRenderer`, `HostContext`, the `KeyEvent` type and `toKeyEvent(data)`, which turns pi-tui input into OpenTUI's key event shape, Kitty keyboard protocol sequences included.
- `./core`: `TextAttributes` with OpenTUI's bit values, and the `CliRenderer` type (`destroy()`, `closed`).
- `./theme`: `theme`, the mockup palette's eighteen keys as sentinels that are resolved when a frame is painted; `MOCKUP_PALETTE`, the mockup's own hex for parity runs; `resolveTheme(piTheme)`, which maps the palette onto the running pi theme through the `THEME_MAP` table (`token`, `mix`, the terminal default and reverse video) and paints each token as pi paints it, palette indexes, terminal-default colours and faint tokens included; and `TERMINAL_DEFAULT` and `TERMINAL_INVERSE`, the two resolved values that are not colours.
- The renderer is checked against OpenTUI 0.8.3: a committed set of frames for tiny trees (`tests/fixtures/opentui-golden.json`) covers borders and titles, row shrinking, word wrap inside rows, overflow, `zIndex`, absolute positioning, percentage sizes, wide glyphs and the attribute bits, compared cell for cell.
- A `<text>` wraps by OpenTUI 0.8.3's word-wrap rule: a line may break after whitespace and after `- / \ . , ; : ! ? ( ) [ ] { }`, between CJK characters and where one meets an ASCII word character; whitespace that would pass the edge ends the line and is left out, so a trailing space costs no row; indentation is kept and wraps. `tests/fixtures/opentui-wrap.json` holds 631 texts with the rows OpenTUI made of each, and every one is compared.
