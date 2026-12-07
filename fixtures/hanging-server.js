#!/usr/bin/env node
// Never answers the handshake: used to test probe timeouts.
import readline from "node:readline";

readline.createInterface({ input: process.stdin });
setInterval(() => {}, 1000);
