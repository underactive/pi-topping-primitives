# Consumer dev story

How a topping consumes the libraries in this workspace. The decision this document records: **commit only published registry ranges; link locally without saving.**

The checkouts are symlinked into `~/.pi/agent/extensions`, so each one resolves its own `node_modules` at runtime. That is why every mode below ends with an install inside the consumer checkout.

**Latest release: 0.12.0.** It is additive (a new `./classifier` subpath: the Jev classifier plumbing routesense and persona-audit share); 0.11.0 added the `./glyphs` thinking-level labels. A consumer commits `^0.12.0`. routesense and persona-audit adopt the classifier; the others bump the range only. pi-switchyard has no dependency. compact and bash-gate are retired. A caret range on 0.x stops at the next minor, so every consumer must move together to avoid two copies of the package in a shared pi install.

## 1. Published: the committed state

The only form that may appear in a committed `package.json`:

```sh
npm install @underactive/pi-topping-primitives@^0.N.0
npm install -D @underactive/pi-topping-test-utils@^0.N.0
```

`npm install` may reformat `package.json` (indent, key order); restore the formatting so the diff shows the dependency and nothing else.

That range only resolves once 0.1.0 is on the registry: hand a consumer `^0.1.0` before the first publish and its `npm install` or `npm ci` fails with a 404 for the package. Until the package is published, the `--no-save` link and the tarball below are the pre-publish path.

After pulling a change that adds or bumps a dependency, run `npm install` in every symlinked checkout before starting pi. Without it the checkout has no copy to resolve and the extension fails on its first import.

Never commit a `file:` or `link:` spec. Consumer CI runs on a machine where that path does not exist, and `pi install npm:<topping>` installs the published tarball, whose spec points at nothing.

## 2. Linked: iterating on unpublished changes

```sh
# in the consumer checkout
npm install --no-save ../pi-topping-primitives/packages/primitives
```

`--no-save` puts a symlink in `node_modules` and leaves `package.json` and `package-lock.json` untouched, so nothing can leak into a commit. A watch build exists because the `compiled` condition points at `dist/`; pi itself needs no build, since jiti reads the TypeScript source through `default`.

So leave the compiler watching the primitives build, either from the repository root or from the package:

```sh
npm run build:watch -w @underactive/pi-topping-primitives   # from the repository root
cd packages/primitives && npm run build:watch               # equivalently, from the package
```

The script exists only in the package manifests, not at the repository root, where a bare `npm run build:watch` fails with `Missing script`; `-w` from the root is what reaches it.

Two caveats:

- The linked `dist` resolves `@earendil-works/*` from the primitives checkout, so a consumer test can end up with a second copy of pi-tui next to the one the consumer installed. A second copy is a different class, so identity assertions and `instanceof` across that boundary fail. `--preserve-symlinks` is not a fix on its own: preserved symlinks keep the module URL under `node_modules`, which is exactly what re-triggers `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` when the target is TypeScript source. The flag is only safe together with `-C compiled`, where the target is JavaScript and needs no type stripping.
- The link survives only until the next `npm install` or `npm ci`, which drops it. Re-run the `--no-save` install after either.

## 3. Tarball: the pre-publish gate

```sh
mkdir -p "$TMPDIR/pt-prim"
npm pack -w <pkg> --pack-destination "$TMPDIR/pt-prim"
npm install --no-save <tgz>
```

Pack from the repository root so the workspace layout and `prepack` behave as they do for a real publish; install the tarball in every consumer migrated in that phase. Then run typecheck, tests, and the live smoke test (`pi -ne -e ./index.ts --model <id>`, the command handoff section 5 specifies). Publish only after all of them pass. This is the only mode that installs a packed artifact into a consumer. It is not the only one that exercises `prepack` and the `files` list: `npm run check:pack` runs `npm pack --dry-run --json --workspaces`, which runs every `prepack` and asserts the file list without installing anything, and it is part of `npm run check` and of CI.

## The OpenTUI packages

`@underactive/pi-topping-opentui` is a runtime dependency and `@underactive/pi-topping-opentui-tools` a devDependency. They are committed as registry ranges like the other two (mode 1), and neither is published yet. They do not depend on `primitives`, so taking them does not move a consumer's `primitives` range. Four things differ from `primitives`.

### One copy of `react`

The generated files import `react` themselves, and the runtime renders them with `react`. Both must resolve to the same copy: a component that calls a hook from one React while another React renders it fails on its first render. The runtime pins `react` to an exact version and brings it along, so a consumer gets one copy by not declaring `react` itself. A consumer that has to declare it uses the same exact version.

### Link mode is not enough; install tarballs

A `--no-save` folder install (mode 2) creates a symlink and does not install the linked package's own dependencies in the consumer. `primitives` has none, so nothing goes missing there. The runtime has three (`react`, `react-reconciler`, `yoga-layout`): through a link, the generated files in the consumer find no `react` at all, or a different copy than the runtime's. So for these two packages, iterate on unpublished changes with packed tarballs (mode 3), both in one install:

```sh
mkdir -p "$TMPDIR/pt-prim"
npm pack -w @underactive/pi-topping-opentui -w @underactive/pi-topping-opentui-tools --pack-destination "$TMPDIR/pt-prim"
npm install --no-save "$TMPDIR/pt-prim/underactive-pi-topping-opentui-0.N.0.tgz" "$TMPDIR/pt-prim/underactive-pi-topping-opentui-tools-0.N.0.tgz"
```

One install, because the tools depend on the runtime at one exact version. Given both tarballs, npm satisfies that dependency from the runtime's tarball. Given the tools' tarball alone, it asks the registry for the runtime and fails with `E404` until that version is published. As in mode 2, the next `npm install` or `npm ci` removes both. A tarball is a copy and not a link, so pack and install again after every change in the primitives checkout.

### Typechecking generated code

The generated files and the runtime's declarations both use React's types, and the runtime brings no type packages along. A consumer that typechecks the generated files needs `@types/react` (19, to match the runtime's `react`) in its own `devDependencies`. The generated files import each other with `.ts` specifiers, so the consumer's tsconfig also needs `allowImportingTsExtensions`, with `noEmit` and `module: "NodeNext"`.

### The command runs compiled JavaScript

`pi-topping-opentui` is a small committed JavaScript launcher that imports the tools' `dist/`, because Node does not strip types from a file under `node_modules`. A tarball or a registry install always carries `dist/`. A link has it only after `npm run build -w @underactive/pi-topping-opentui-tools` in the primitives checkout; without it the command says so and exits 2.

`pi-topping-opentui parity` runs each case in a child Node process that it starts with `--conditions=compiled`, so the runtime that process imports from the consumer's `node_modules` resolves to JavaScript. The generated `.ts` files are in the consumer's own tree, where Node strips types itself. A consumer adds no flag for this. A consumer test that imports generated files directly does need `-C compiled`, like any other test that imports these packages.

CI usually has no checkout of the mockup repository; there the check is `pi-topping-opentui port --check --offline`, which needs only the manifest and the generated files. The [tools README](../packages/opentui-tools/README.md) has the manifest, the commands and what each check can and cannot see.

## Runner notes

Verify runner behavior against the packed or registry package, not only a `--no-save` link: Node realpaths a symlink outside `node_modules`, which can hide a missing `-C compiled` or resolve package source instead of `dist`.

| Runner | Change |
| --- | --- |
| `node:test` on `.ts` entries | add `-C compiled` |
| moa-fusion's `.mjs` tests | keep `-C compiled` and `--experimental-transform-types` on the parent command; tests relaunch child processes, which inherit those flags |
| statusline | keeps `--import ./src/tests/ts-resolve.ts` and adds `-C compiled`; the hook only rewrites relative `.js` specifiers |
| sensei (vitest) | `resolve.conditions: ["compiled"]`; verified against the published package |

## Per-repo checklist

Handoff section 7, with two corrections from this phase.

1. `package.json`: add `"@underactive/pi-topping-primitives": "^0.12.0"` (the latest release) under `dependencies`, and `"@underactive/pi-topping-test-utils": "^0.1.0"` under `devDependencies`. Do not touch `peerDependencies` or `files`. **Correction (a):** a registry range is the only committable form. `file:` links exist for `--no-save` work only.
2. Test script: `node -C compiled --test ...`. moa-fusion's `.mjs` tests keep `-C compiled` and `--experimental-transform-types` on the parent command so relaunches inherit them. Sensei uses `resolve.conditions: ["compiled"]`, verified against the published package; see the runner notes.
3. `npm install` in the checkout. With a `file:` link, run `npm run build` in the primitives checkout first.
4. Replace the vendored module with imports from the package subpath. Delete the tests that moved; keep one host-level smoke assertion.
5. Remove the "vendored from" header comment and the "mirror test as drift alarm" claim; both are obsolete once the code lives here.
6. `npm run typecheck`, `npm test`, live smoke test, and a CHANGELOG entry naming any behaviour change.
7. Commit per repo with a message that names the primitives version adopted.

## Correction to handoff Phase 0 step 5

Phase 0 step 5 says that with a `file:` link "even plain `node --test` works in that mode". That holds for single-file entries only.

Node realpaths the symlink out of `node_modules`, which lifts the `node_modules` type-stripping restriction, so a test file that imports the package gets TypeScript source and runs. But the `.js`-to-`.ts` specifier rewrite, which lets a module's own `import "./x.js"` reach `x.ts`, is a jiti feature, not a Node one. A package module that spans two files therefore still fails under plain `node --test` with an unresolved `./x.js` specifier. It needs the resolve hook (`--import .../tools/ts-resolve.ts`) or `-C compiled`.

Same correction, stated as a rule: plain `node --test` is enough only while the entry a consumer imports is a single file. Every real consumer should plan on the hook or the flag.
