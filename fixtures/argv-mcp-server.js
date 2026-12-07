#!/usr/bin/env node
// MCP stdio server that reports its own argv, used to prove .cmd argument passing.
import readline from "node:readline";

const argv = process.argv.slice(2);
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (message.method === "initialize") {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          protocolVersion: message.params?.protocolVersion || "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: `argv:${JSON.stringify(argv)}`, version: "1.0.0" },
        },
      }) + "\n",
    );
  } else if (message.method === "tools/list") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [] } }) + "\n");
  }
});
