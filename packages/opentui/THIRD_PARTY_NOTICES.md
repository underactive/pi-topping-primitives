# Third-party notices

## OpenTUI

`src/host/reconciler.ts` is adapted from the React host config of `@opentui/react` 0.8.3
(`src/reconciler/host-config.ts` and `src/reconciler/reconciler.ts`): the reconciler mode flags, the
microtask and timeout scheduling hooks, the update-priority handling, the suspense and transition
stubs and the root creation arguments follow it. The instance and mutation methods are rewritten for
this package's own host tree, and the error callbacks are replaced so that nothing is written to the
console.

The word wrap in `src/host/text.ts` follows the native text layout of `@opentui/core` 0.8.3
(`packages/native/src/utf8.zig` and `packages/native/src/text-buffer-view.zig`): the characters a
line may break after, the code point ranges treated as CJK, the script-transition and
inter-character breaks, and the way pieces and whitespace are placed on a line are taken from it. It
is written anew in TypeScript over graphemes; no Zig source is included.

The rest of the package reimplements, from its observed behaviour, the part of OpenTUI's `<box>` and
`<text>` rendering that the pi-topping mockups use; no other OpenTUI source is included. The frames
in `tests/fixtures/opentui-golden.json` and the wrapped rows in `tests/fixtures/opentui-wrap.json`
were produced by `@opentui/core` 0.8.3 and are test data only; they are not part of the published
package.

- Source: <https://github.com/anomalyco/opentui> (`packages/react`, `packages/native`)
- License: MIT

```
MIT License

Copyright (c) 2025 opentui

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
