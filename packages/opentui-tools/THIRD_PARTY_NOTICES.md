# Third-party notices

## Babel

`cleanJsxText` in `src/port/jsx-text.ts` is adapted from `cleanJSXElementLiteralChild` in `@babel/types`
(`src/utils/react/cleanJSXElementLiteralChild.ts`): the rule that decides which whitespace in JSX text is
layout and which is content. It is ported line for line so that a converted element gets the same children a
JSX compiler would have given it.

- Source: <https://github.com/babel/babel> (`packages/babel-types`)
- License: MIT

```
MIT License

Copyright (c) 2014-present Sebastian McKenzie and other contributors

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## mulberry32

The generator `installDeterminism` installs in `src/parity/determinism.ts` is mulberry32 by Tommy Ettinger,
which its author released into the public domain. It is used so that a parity run and the golden generator
draw the same numbers.

## OpenTUI

No OpenTUI source is included. The frames in `tests/fixtures/mockup/parity/golden/counter.json` were painted
by `@opentui/core` 0.8.3 (MIT, copyright (c) 2025 opentui, <https://github.com/anomalyco/opentui>) and are
test data only; they are not part of the published package.
