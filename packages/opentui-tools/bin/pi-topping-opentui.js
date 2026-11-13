#!/usr/bin/env node
// The `pi-topping-opentui` command.
//
// Plain JavaScript, and committed, on purpose. Node will not strip types from a
// file under `node_modules`, so an installed package cannot run its TypeScript
// source, and npm only links a `bin` whose file exists when the package is
// installed. This launcher always exists; the code it starts is the compiled
// build in `dist/`, which `npm run build` and `npm pack` produce.
import { existsSync } from "node:fs";

const entry = new URL("../dist/cli/index.js", import.meta.url);
if (existsSync(entry)) {
	await import(entry.href);
} else {
	process.stderr.write(
		"pi-topping-opentui: the compiled build is missing (dist/cli/index.js).\n" +
			"In the pi-topping-primitives workspace, run:\n" +
			"  npm run build -w @underactive/pi-topping-opentui-tools\n",
	);
	process.exitCode = 2;
}
