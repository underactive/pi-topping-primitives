/**
 * The CLI's help. Written for a reader who has never seen the tool: it has to
 * be enough to run a port and a parity check without opening anything else.
 */

/** The full `--help` text, ending in a line break. */
export function helpText(version: string): string {
	return `pi-topping-opentui ${version}

Port React-on-OpenTUI mockups (.tsx) to plain TypeScript that Pi can load, and
prove the port against frames captured from real OpenTUI. The port is
deterministic: the same mockup and manifest give the same bytes everywhere.

A first port, start to finish
  1. Write opentui-port.json next to the consumer's package.json (see below).
  2. pi-topping-opentui port      converts the mockup into "out"
  3. pi-topping-opentui parity    proves "out" against the golden frames
  4. Commit "out" untouched, and have CI run
     pi-topping-opentui port --check --offline
  Goldens and cases are made in the mockup repository, never here.

Usage
  pi-topping-opentui port   [--manifest <file>]
  pi-topping-opentui port   --check [--offline] [--manifest <file>]
  pi-topping-opentui parity [--case <name>]... [--frames <dir>]
                            [--manifest <file>]
  pi-topping-opentui --help | --version

Commands
  port
      Convert every file the manifest lists and write the result to the
      manifest's "out" directory. Generated files that the manifest no longer
      lists are deleted. Running it twice changes nothing the second time.
      Never edit a generated file: change the mockup and run the port again.

  port --check
      Write nothing. Convert in memory and compare with the files on disk.
      Fails when a generated file was edited by hand, is stale, is missing, or
      when "out" holds a file the manifest does not generate. Needs the mockup
      source on disk.

  port --check --offline
      The same check without the mockup source: each file's body must match
      the hash in its header, and the set of files must be the manifest's.
      Use it in CI, where the mockup repository is not checked out. It cannot
      see a mockup that changed after the last port; the full check can.

  parity
      Replay each case's key script against the converted components, one
      Node process per case, and compare every cell (character, foreground,
      background, bold and dim) with the golden frames. Prints, per frame, how
      many character rows and style cells differ, and the first differences.

Options
  --manifest <file>  The manifest. Default: opentui-port.json in the current
                     directory.
  --check            With port: verify, do not write.
  --offline          With port --check: do not read the mockup source.
  --case <name>      With parity: run this case only. Repeat it for several.
                     Default: every case in the manifest's "cases".
  --frames <dir>     With parity: also save what was rendered, as
                     <dir>/<case>.json, in the golden file format.
  -h, --help         Show this text.
  --version          Print the version.

The manifest (opentui-port.json, in the repository that receives the port;
every path is relative to the manifest)
  {
    "source": "../pi-topping-mockups/src",
    "out": "src/ui/generated",
    "files": ["ui.tsx", "topping/data.ts", "topping/settings-dialog.tsx"],
    "theme": "./theme",
    "dataModules": ["topping/data"],
    "entries": [],
    "parity": "../pi-topping-mockups/parity",
    "cases": ["topping-settings"]
  }
  source       The mockup source directory.
  out          Where generated files go. Nothing else may live there.
  files        What to convert, relative to "source". x.tsx is written as x.ts.
               Every relative import in a listed file must reach another listed
               file or the theme.
  theme        The mockup's theme module, relative to "source". Default
               "./theme". It is never written; imports of it are redirected
               to @underactive/pi-topping-opentui/theme, so colours follow the
               user's Pi theme.
  dataModules  Listed files that hold design metadata and samples. They may not
               import React or OpenTUI. Data that exists only at run time must
               reach a component through its props, not through these.
  entries      Listed files allowed to import createCliRenderer and createRoot.
               Default []: a component file that imports them is an error.
  parity       Directory holding cases/<name>.json and golden/<name>.json.
               Default: "parity" next to "source".
  cases        The case names this repository checks.

What a mockup may use
  <box> and <text> with the props the runtime draws, your own components,
  useKeyboard, useTerminalDimensions and useRenderer from @opentui/react,
  TextAttributes and CliRenderer from @opentui/core, anything from react, and
  relative imports of listed files. Anything else is reported as file:line and
  nothing is written. Enums, namespaces, parameter properties, "import =",
  "export =" and <T>value casts are refused too, so that generated files load
  under Node's type stripping as well as under Pi's loader.

Exit codes
  0  done; or the check or parity run found no difference
  1  unsupported construct, failed check, or parity difference
  2  wrong usage, or a manifest that cannot be read or is not valid

Examples
  pi-topping-opentui port
  pi-topping-opentui port --check --offline
  pi-topping-opentui parity
  pi-topping-opentui parity --case topping-settings --frames /tmp/frames
`;
}
