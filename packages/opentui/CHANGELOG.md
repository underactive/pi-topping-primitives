# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.14.0] - 2026-11-12

### Added

- First release, at the workspace's lockstep version. Runs React components written for OpenTUI (`<box>`, `<text>`, `useKeyboard`) inside pi through a React reconciler, Yoga layout and a cell painter, with `react` 19.3.1, `react-reconciler` 0.33.0 and `yoga-layout` 3.2.1 as exact dependencies and no native code.
- `./host`: `showOpenTuiDialog(ctx, build, { title, width, maxHeight, fallback, onError? })` shows a tree as a modal pi overlay. It reports the title as OSC 7501 question-blocked status like `showMenu`, sizes the overlay to the dialog (as tall as its content, at most `maxHeight` of the terminal's rows, every line exactly the overlay's width), resolves with `fallback` outside TUI mode, rejects when React reports an uncaught error, and unmounts the tree when pi disposes the component. `mountOpenTui(element, { width, height, theme, onCommit?, onExit?, onError?, fitContent? })` is the layer below and returns `lines()`, `cells()`, `charFrame()`, `input()`, `resize()`, `setTheme()` and `unmount()`. Errors are routed to `onError` and never to the console.
- `./react`: `useKeyboard`, `useTerminalDimensions`, `useRenderer`, `HostContext`, the `KeyEvent` type and `toKeyEvent(data)`, which turns pi-tui input into OpenTUI's key event shape, Kitty keyboard protocol sequences included.
- `./core`: `TextAttributes` with OpenTUI's bit values, and the `CliRenderer` type (`destroy()`, `closed`).
- `./theme`: `theme`, the mockup palette's eighteen keys as sentinels that are resolved when a frame is painted; `MOCKUP_PALETTE`, the mockup's own hex for parity runs; `resolveTheme(piTheme)`, which maps the palette onto the running pi theme through the `THEME_MAP` table (`token`, `mix`, the terminal default and reverse video) and paints each token as pi paints it, palette indexes, terminal-default colours and faint tokens included; and `TERMINAL_DEFAULT` and `TERMINAL_INVERSE`, the two resolved values that are not colours.
- The renderer is checked against OpenTUI 0.8.3: a committed set of frames for tiny trees (`tests/fixtures/opentui-golden.json`) covers borders and titles, row shrinking, word wrap inside rows, overflow, `zIndex`, absolute positioning, percentage sizes, wide glyphs and the attribute bits, compared cell for cell.
- A `<text>` wraps by OpenTUI 0.8.3's word-wrap rule: a line may break after whitespace and after `- / \ . , ; : ! ? ( ) [ ] { }`, between CJK characters and where one meets an ASCII word character; whitespace that would pass the edge ends the line and is left out, so a trailing space costs no row; indentation is kept and wraps. `tests/fixtures/opentui-wrap.json` holds 631 texts with the rows OpenTUI made of each, and every one is compared.
