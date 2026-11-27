# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.15.0] - 2026-11-27

### Added

- Port `onMouseDown` and `onMouseScroll` on both intrinsics and the type-only `MouseEvent` import. Parity cases can replay SGR press, release and wheel input through pi-compatible gesture routing and compare against real OpenTUI mouse goldens.

### Changed

- The exact dependency on `@underactive/pi-topping-opentui` follows the workspace to 0.15.0, the first runtime with `Mounted.handleMouse()`, which a mouse case's replay calls.

## [0.14.4] - 2026-11-25

### Changed

- The example manifest in `--help` and in the README points at `../pi-topping-mockups`, the new name of the mockup repository (it was `opentui-dialogs`). The tool does not know the name: each consumer's `opentui-port.json` says where its mockups are, so a manifest that still names the old directory needs its `source` and `parity` paths changed by hand. The exact dependency on `@underactive/pi-topping-opentui` follows the workspace to 0.14.4.

## [0.14.3] - 2026-11-17

### Changed

- Version moves to 0.14.3 in lockstep with the workspace, and the exact dependency on `@underactive/pi-topping-opentui` follows it to 0.14.3; no API change.

## [0.14.2] - 2026-11-16

### Changed

- Version moves to 0.14.2 in lockstep with the workspace, and the exact dependency on `@underactive/pi-topping-opentui` follows it to 0.14.2, so the parity runner replays key scripts against the runtime that commits each key before the next; no API change.

## [0.14.1] - 2026-11-13

### Changed

- Version moves to 0.14.1 in lockstep with the workspace; no API change.

## [0.14.0] - 2026-11-12

### Added

- First release, at the workspace's lockstep version. A development dependency: the build-time half of `@underactive/pi-topping-opentui`, with `typescript` 5.9.3 as an exact dependency because its printer writes every generated file.
- `pi-topping-opentui`, a command with `port`, `port --check [--offline]` and `parity [--case <name>]... [--frames <dir>]`, a `--manifest <file>` option and a `--help` that is enough to run a port and a parity check from. Exit codes: 0 done or no difference, 1 an unsupported construct, failed check or parity difference, 2 wrong usage or an invalid manifest. The `bin` is a committed JavaScript launcher that starts the compiled build, so the command works from a packed install, where Node cannot run TypeScript source, and is linked by npm on a fresh clone.
- `./port`: `convert(manifest)` turns React-on-OpenTUI mockup source into plain TypeScript, byte for byte the same on every machine. JSX becomes `createElement` calls with a JSX compiler's text rule, `@opentui/*` and the mockup theme are redirected to the runtime package, relative imports get the `.ts` suffix a NodeNext consumer needs (`index.ts` for a directory), a component with attributes and children gets a `children: undefined as never` props entry so that the call typechecks, and imports never used as a value are marked `type` so that Node's type stripping and Pi's loader see the same module graph. Anything outside the whitelist is reported as `file:line` and nothing is written. `writeGenerated` writes the result and deletes generated files the manifest no longer lists; `loadManifest` and `parseManifest` validate `opentui-port.json` and report every problem at once.
- `./port`: `check(manifest, { offline })`. Offline it verifies each file's body against the hash in its header and the set of files against the manifest, without the mockup source; in full it also converts again and compares bytes, which catches a stale port.
- `./parity`: `runCase` and `runCaseInChild` replay a case's key script against the converted components with the clock, the time zone and `Math.random` pinned, feeding input through pi-tui's `StdinBuffer` and settling each step without a fixed sleep; `diffFrames` and `formatDiff` compare the frames with a golden cell by cell and report, per frame, the differing character rows and style cells with the first differences. One process per case.
