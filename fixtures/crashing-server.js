#!/usr/bin/env node
// Exits before answering: used to test probe failure reporting.
process.stderr.write("boom: cannot start\n");
process.exit(3);
