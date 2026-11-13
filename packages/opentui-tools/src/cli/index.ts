/**
 * The executable's body. `bin/pi-topping-opentui.js` imports the compiled
 * form of this module; the package's tests call `main` directly.
 */
import { main } from "./main.js";

process.exitCode = await main(process.argv.slice(2));
