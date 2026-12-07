#!/usr/bin/env node
// Runs the bundled CLI from the plugin root. The whole plugin directory is
// copied on install, so this relative import resolves inside the installed copy.
import { main } from "../../../src/cli.js";

process.exitCode = await main(process.argv.slice(2));
