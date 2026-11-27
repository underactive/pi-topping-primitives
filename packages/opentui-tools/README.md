# @underactive/pi-topping-opentui-tools

A library, not an extension.

Turns the React-on-OpenTUI mockups of the pi-topping dialogs into plain TypeScript that Pi's loader runs, and proves the result against frames captured from real OpenTUI. It is the build-time half of [`@underactive/pi-topping-opentui`](../opentui), which is the runtime the converted code imports.

Three things are in the package:

- a **converter** (`port`): `.tsx` in, `.ts` out, the same bytes on every machine;
- a **check** (`port --check`): tells you when a generated file was edited by hand or has gone stale;
- a **parity runner** (`parity`): replays key and mouse scripts against the converted components and compares every cell with a golden frame.

All three are reachable from one command, `pi-topping-opentui`, and from two subpaths, `./port` and `./parity`.

## Install

A topping takes it as a development dependency, next to the runtime as a normal one:

```sh
npm install @underactive/pi-topping-opentui@^0.14.4
npm install -D @underactive/pi-topping-opentui-tools@^0.14.4
```

`devDependencies` only. Nothing here runs inside Pi; it runs when a developer or an agent ports a mockup, and in CI. To try a change before it is published, install both from packed tarballs as [`docs/consumers.md`](../../docs/consumers.md) describes (mode 3). A `--no-save` link of this package alone also works, as long as `npm run build` has been run in it.

`typescript` is a dependency, pinned to exactly 5.9.3. Its printer writes every generated file, so its version is part of the converter: another version could move a line break and every `--check` would fail on the next machine. `convert` refuses to run on any other version.

## A first port

In the repository that receives the port, next to its `package.json`, write `opentui-port.json`:

```json
{
	"source": "../pi-topping-mockups/src",
	"out": "src/ui/generated",
	"files": ["ui.tsx", "dialogs.tsx", "topping/pi.ts", "topping/data.ts", "topping/settings-dialog.tsx", "topping/setup-dialog.tsx"],
	"theme": "./theme",
	"dataModules": ["topping/data"],
	"entries": [],
	"parity": "../pi-topping-mockups/parity",
	"cases": ["topping-settings", "topping-setup"]
}
```

Then:

```sh
npx pi-topping-opentui port                      # convert the mockup into "out"
npx pi-topping-opentui parity                    # prove "out" against the goldens
npx pi-topping-opentui port --check --offline    # what CI runs
```

Commit `out` untouched. To change a dialog, change the mockup and run the port again; never edit a generated file. `npx pi-topping-opentui --help` prints all of this, and is written to be enough on its own.

Exit codes: `0` done or nothing differs; `1` an unsupported construct, a failed check or a parity difference; `2` wrong usage or a manifest that cannot be read or is not valid.

## The manifest

Every path is relative to the manifest's directory. Unknown keys are an error, so a misspelt field cannot be silently ignored, and every problem is reported in one pass.

| Field | Required | Meaning and validation |
| --- | --- | --- |
| `source` | yes | The mockup source directory. |
| `out` | yes | Where generated files go. It must be a directory below the manifest, separate from `source`, and it holds generated files only: a file there that this tool did not write stops the port. Names starting with a dot are ignored. |
| `files` | yes | What to convert, relative to `source`, written with `/`, ending in `.ts` or `.tsx`, with no `.` or `..` segment. `x.tsx` is written as `x.ts`; two entries that would land on the same output are an error. At least one. Order does not matter: the list is sorted before use. |
| `theme` | no, `"./theme"` | The mockup's theme module, relative to `source`. It is never written; every import that resolves to it is redirected to `@underactive/pi-topping-opentui/theme`, which is what makes colours follow the user's Pi theme. It may not appear in `files`, and only the name `theme` may be imported from it. |
| `dataModules` | no, `[]` | Listed `.ts` files that hold design metadata and samples, named without their extension. A data module may not import `react` or `@opentui/*`. Listing one documents the rule that goes with it: data that exists only at run time reaches a component through its props, never through these modules. |
| `entries` | no, `[]` | Listed files allowed to import `createCliRenderer` and `createRoot`. Anywhere else those imports are an error, because a file that creates its own renderer is a mockup entry point and needs a hand-written adapter in Pi, not a conversion. The runtime exports neither name, so a converted entry does not typecheck; the field exists for robustness runs over a whole mockup tree. |
| `parity` | no, `<source>/../parity` | The directory holding `cases/<name>.json` and `golden/<name>.json`. |
| `cases` | no, `[]` | The parity cases this repository checks, by name. |

## What the converter does

It parses each file with the TypeScript compiler, rewrites the nodes below, and prints the result with TypeScript's printer. Types and comments are kept. Nothing else is changed.

- **JSX** becomes `__h(tag, props, ...children)`, and `<>` becomes `__Fragment`. A file that had JSX gains one import, first: `import { createElement as __h, Fragment as __Fragment } from "react";`. Children stay separate arguments, as a JSX compiler passes them, so React raises no missing-key warning.
- **JSX text** follows a JSX compiler's whitespace rule: lines are trimmed where they touch a line break, empty lines disappear, the rest are joined with one space, and whitespace that shares a line with content is kept.
- **Components with children** get one extra props entry, last: `children: undefined as never`. `createElement` replaces `props.children` with the arguments that follow, so the entry never reaches the component; without it, `tsc` rejects the call for any component whose props require `children` (TS2769). It is added only when the element has both attributes and at least one child argument. With no attributes the props stay `null`, which already typechecks.
- **`@opentui/react`** and **`@opentui/core`** are redirected to the runtime's `./react` and `./core`; the theme module to `./theme`; `react` is left alone.
- **Relative imports** get the suffix a NodeNext consumer needs: `./ui` becomes `./ui.ts`, a directory becomes `./dir/index.ts`, and `.tsx`, `.js` and `.jsx` become `.ts`. They are resolved against the mockup tree the way TypeScript resolves them, file before directory. The same goes for `export … from` and `import("…")` types.
- **Imports never used as a value** are marked `type`, and an import with nothing left at run time becomes `import type`. A compiling loader such as Pi's drops those imports silently; Node's type stripping keeps them and then fails to link. Marking them makes every loader see the same module graph.
- Line endings are normalised to LF and a byte order mark is dropped before parsing.

## What it refuses

Anything outside the list below is reported as `file:line` in the mockup, every issue in every file, and nothing is written. The converter does not guess.

- Intrinsics: `box`, `text`.
- `<box>` props: `key width height minWidth minHeight maxWidth maxHeight flexDirection flexGrow flexShrink justifyContent alignItems alignSelf padding paddingLeft paddingRight paddingTop paddingBottom backgroundColor border borderStyle borderColor title position top left right bottom zIndex overflow onMouseDown onMouseScroll`.
- `<text>` props: `key fg bg attributes onMouseDown onMouseScroll`.
- A spread on an intrinsic must be an object literal, or a conditional between object literals, so that its props can be checked too.
- From `@opentui/react`: `useKeyboard useTerminalDimensions useRenderer`. From `@opentui/core`: `TextAttributes CliRenderer` and the type-only `MouseEvent`. Named imports only.
- Modules: `react`, the two above, and relative imports that reach a file listed in the manifest or the theme. No other package, no Node builtin, no dynamic `import()`.
- No HTML entity in JSX text or in a JSX string attribute, no JSX string attribute that spans lines, no spread children, no type arguments on a JSX element, no namespaced tag or attribute.
- No syntax that cannot be erased: `enum`, `namespace`, parameter properties, `import =`, `export =`, `<T>value` casts and decorators. Their `declare` forms are fine. This keeps generated files loadable by Node's type stripping, which is how the parity runner loads them, as well as by Pi's loader.
- `__h` and `__Fragment` are reserved, and a `#!` line is refused because the header must be the first line.

## Mouse cases

Both intrinsics accept `onMouseDown` and `onMouseScroll`; no release, click, hover, drag or other event props are supported, including in literal spreads. Import `MouseEvent` as a type from `@opentui/core`. An action checks `button === 0` and activates on left **press**, before release. `type`, `x/y`, `currentTarget.x/y`, modifiers, `scroll?.direction/delta` and `stopPropagation()` are the common event API. Coordinates are zero-based and terminal-absolute; subtract the current handler's outer origin (border and padding included) for local position. Do not depend on other OpenTUI fields or `preventDefault()`.

A case records one SGR sequence per step, with one-based terminal cells. Follow every press immediately with its release on the same cell and button:

```json
["press", "\u001b[<0;12;6M"],
["release", "\u001b[<0;12;6m"],
["wheel down", "\u001b[<65;12;6M"],
["wheel up", "\u001b[<64;12;6M"]
```

The press frame contains the action; release and pi's synthesized click do not activate again. Each wheel is one step with delta `1`, even when pi's logical-line multiplier or acceleration is larger. Real OpenTUI also sends non-left down events; a handler must ignore them so its behavior matches pi. For selectable viewer text leave the body without a press handler. Wheel events inside the visible modal are consumed even when no handler runs. See the runtime README for propagation, clipping, host forwarding, stacking and error behavior.

## Generated files and the check

Every generated file starts with one line:

```
// GENERATED by pi-topping-opentui from <path relative to source> (<sha256 of the mockup file>); body <sha256 of everything after this line>. Do not edit; re-run the port.
```

`port --check` writes nothing and exits 1 on any of these:

| Problem | Offline | Full |
| --- | --- | --- |
| a body that no longer matches its recorded hash (edited by hand) | yes | yes |
| an expected file missing, or without a header (replaced by hand) | yes | yes |
| a header that names another mockup file | yes | yes |
| a file in `out` that the manifest does not generate | yes | yes |
| output that differs from converting the mockup again (stale mockup, changed manifest or tool) | no | yes |
| a mockup that no longer converts | no | yes |

`--offline` needs only the manifest and `out`, which is what CI has when the mockup repository is not checked out. It cannot see a mockup that changed after the last port, and it cannot see an edit that also rewrote the hash in the header. The full check sees both.

## Parity

A case is a JSON file shared with the golden generator in the mockup repository:

```json
{
	"module": "topping/settings-dialog",
	"export": "ToppingSettings",
	"width": 104,
	"height": 31,
	"props": { "initial": { "import": ["topping/data", "DEFAULT_VALUES"] }, "notice": { "value": true } },
	"steps": [["initial", ""], ["down", "\u001b[B"], ["jobs finished", "", 3000]]
}
```

`pi-topping-opentui parity` runs each case like this:

1. A new Node process per case. One generated module draws random numbers while it loads, and a module loads once per process, so only a fresh process starts every case from the same sequence the golden generator had.
2. The clock is pinned to 2026-11-12T17:28:40Z, the zone to UTC and `Math.random` to a fixed seed, the same three the golden generator pins. The seed is restarted immediately before the first generated module is imported.
3. The component is imported from `<out>/<module>.ts`, given the case's props and `onDone: () => {}`, wrapped in the same full-size centred box the mockup's entry files use, and mounted with `mountOpenTui` and the mockup's own palette (`MOCKUP_PALETTE`), so colours are comparable.
4. Each step's bytes go through pi-tui's `StdinBuffer`. SGR mouse sequences become pi-shaped events and follow pi's component press-target, release/click and selection-fallback routing; all other sequences go to the key handler. The initial frame is published before input.
5. The step is settled when the input buffer is empty and the runtime has committed nothing across two turns of the event loop. No fixed sleep is involved. The buffer condition matters: pi-tui holds a lone escape for 10 ms, and a frame taken before it is released would miss the key. If a step has a `waitMs`, that long is then waited in real time and the step is settled again.
6. One frame is captured per step and compared with the golden: `chars` row by row, and `colors` cell by cell as `fg/bg/attributes & 3`. A missing colour is the string `null`; the empty string an older capture script wrote there compares equal to it.

A component that throws fails the run instead of producing a blank frame. A key or mouse handler's error, and the error the runtime rethrows from a frame read after a failed render, are reported with the case and the step they happened in.

The report has a line per frame with the number of differing character rows and differing style cells, the totals, and the first three differences of each kind with the row and column they sit at. Any difference, a missing frame or a changed step label exits 1. `--frames <dir>` saves what was rendered in the golden's file format, one frame per line, for a closer look.

React, the runtime and the generated modules are all resolved from the generated directory, not from this package. A converted component and the host that mounts it have to share one copy of React and one runtime context, and the copy that counts is the one the consumer ships.

Goldens and cases are made in the mockup repository (`bun run golden`). This package only reads them.

## How the command runs

The `bin` is `bin/pi-topping-opentui.js`: a few lines of committed JavaScript that import `dist/cli/index.js`. That shape is forced by two facts:

- Node will not strip types from a file under `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`), so an installed package cannot run its TypeScript source. A `bin` pointing at `src/cli/index.ts` works only through a symlink.
- npm links a `bin` only if its file exists when the package is installed. A `bin` pointing into `dist/` would be skipped on every fresh clone of this workspace, where nothing is built yet.

So the launcher always exists, and what it starts is the compiled build that `npm run build` and `npm pack` produce. If `dist/` is missing it says so and exits 2.

The process a parity case runs in is started with `--conditions=compiled`, because it imports the runtime package from the consumer's `node_modules` and must get that package's JavaScript. The generated `.ts` files it imports live in the consumer's own tree, where Node strips types natively. Loader options the parent process was started with (`--import`, `--conditions` and the like) are passed on.

## API

### `./port`

```ts
loadManifest(manifestPath: string): PortManifest            // throws ManifestError
parseManifest(value: unknown, manifestPath: string): PortManifest
isManifestError(error: unknown): error is ManifestError

convert(manifest: PortManifest): ConvertResult              // reads the mockup, writes nothing
//   { files: GeneratedFile[], issues: PortIssue[] }           all-or-nothing: issues leave files empty
writeGenerated(manifest: PortManifest, result: ConvertResult): WriteReport
//   { written, unchanged, removed, foreign }                  foreign files stop the write
check(manifest: PortManifest, options?: { offline?: boolean }): CheckResult
//   { ok, mode, expected, problems: CheckProblem[] }

convertSource(input: ConvertSourceInput): ConvertSourceResult // one file, no I/O
formatIssue(issue: PortIssue): string                       // "file:line message"
formatProblem(problem: CheckProblem): string
parseGenerated(text: string): { header: GeneratedHeader; body: string } | undefined
formatHeader(source: string, sourceHash: string, body: string): string
```

plus `cleanJsxText`, `sha256`, `outputPathFor`, `listOutputFiles`, and the whitelist as frozen constants (`INTRINSICS`, `BOX_PROPS`, `TEXT_PROPS`, `OPENTUI_MODULES`, `PASSTHROUGH_MODULES`, `THEME_NAMES`, `RESERVED_IDENTIFIERS`, `RUNTIME_PACKAGE`, `PRINTER_TYPESCRIPT_VERSION`, `MANIFEST_FILE`).

The plan sketched `convert(manifest)` as the whole port. It is split in two here so that `check` can convert without writing: `convert` returns the files, `writeGenerated` puts them on disk.

### `./parity`

```ts
runCase(outDir: string, parityCase: ParityCase | string): Promise<Frame[]>   // in this process
runCaseInChild(outDir: string, caseFile: string, options?: ChildOptions): Promise<ChildRun>
//   { frames, output }                                         one new process; what the CLI uses
diffFrames(golden: readonly Frame[], actual: readonly Frame[], options?: { samples?: number }): FramesDiff
formatDiff(diff: FramesDiff): string

loadCase(path: string): ParityCase        parseCase(value: unknown, name: string): ParityCase
loadFrames(path: string): Frame[]         parseFrames(value: unknown, origin: string): Frame[]
serializeFrames(frames: readonly Frame[]): string
frameFromCells(label: string, cells: readonly (readonly FrameCell[])[]): Frame
installDeterminism(): () => void          // returns the function that undoes it
defaultNodeArguments(execArgv?: readonly string[]): string[]
```

The plan sketched `runCase(entryModulePath, casePath)`. There is no entry module: the case names the module, and the first argument is the generated directory it is found in.

`runCase` pins the clock and `Math.random` while it runs and puts them back afterwards. Use it once per process for a given generated directory; `runCaseInChild` exists so that a caller does not have to think about that.

## Known limits

- **A JSX element and a `createElement` call have different static types.** Under JSX every element is `JSX.Element`; `createElement(Row, …)` is a `FunctionComponentElement<RowProps>` and `createElement("box", …)` a `ReactElement`. An array inferred from one and then pushed the other no longer typechecks: `const rows = items.map((i) => <Row … />); rows.push(<box … />)`. Annotate the array in the mockup (`const rows: ReactNode[] = …`). Two places in the current mockups do this, both in `persona-audit/viewers.tsx`; none is in the files the pilot ports.
- **The value-or-type decision for an import is made on names, not on bindings.** Any identifier with the import's name outside a type position counts as a use. That can leave an unused import unmarked; it cannot mark one that is needed.

## Tests

Two globs, both single-level, as in the sibling packages.

- `tests/*.test.ts` runs under `test:src` with the workspace's resolve hook and needs no build: the converter against a committed snapshot (`tests/fixtures/mockup/expected/*.snap`), idempotence and independence from location, every rejection with its `file:line`, the check in both modes, the differ, the CLI through `main`, and the parity runner against the runtime's source. The generated fixture is also typechecked as a strict NodeNext consumer would, against a stand-in for the runtime's declarations (`tests/fixtures/runtime-stub.d.ts`), because the real ones are build output.
- `tests/exports/*.test.ts` runs under `test:exports` with `-C compiled` and reads `dist/`. `entries.test.ts` holds the runtime's real declarations against what the parity runner assumes about them. `bin.test.ts` packs this package and the runtime with `npm pack --ignore-scripts`, unpacks both into a temporary consumer's real `node_modules`, and runs the command there with no Node flags: `port`, both checks, `parity`, and a typecheck of the generated files against the runtime's real declarations. No registry is contacted.

The compiled leg needs the runtime's `dist/` as well as this package's. The root `npm test` and CI build the packages in order; for this package alone, run `npm run build -w @underactive/pi-topping-opentui` first.

To accept a deliberate change of the converter's output, run `UPDATE_SNAPSHOTS=1 npm run test:src` and review the diff of the `.snap` files. They carry that extension so that no formatter or compiler takes them for source.

The counter golden and the separate mouse golden in `tests/fixtures/mockup/parity/golden/` were painted by `@opentui/core` 0.8.3 under bun, by the same procedure as the mockup repository's generator, and has to be captured again there if the fixture's source or case changes. Nothing in this workspace can produce it. The file is stored as this repository's formatter lays JSON out, one value per line, which is the same data as the generator's one frame per line. To capture it again, lay a scratch directory out like the mockup repository and run that repository's generator in it:

```sh
cp -R tests/fixtures/mockup/src "$SCRATCH/src"
mkdir -p "$SCRATCH/parity/cases"
cp tests/fixtures/mockup/parity/cases/counter.json "$SCRATCH/parity/cases/"
cp "$MOCKUPS/parity/golden.ts" "$SCRATCH/parity/" && cp "$MOCKUPS/tsconfig.json" "$SCRATCH/"
ln -s "$MOCKUPS/node_modules" "$SCRATCH/node_modules"
(cd "$SCRATCH" && bun parity/golden.ts counter)
cp "$SCRATCH/parity/golden/counter.json" tests/fixtures/mockup/parity/golden/ && npx biome check --write tests/fixtures
# For the mouse fixture, copy parity/cases/mouse.json instead and run `bun parity/golden.ts mouse`.
```
