import assert from "node:assert/strict";
import { test } from "node:test";

import { convertConfig } from "../src/convert.js";

test("converts a Cursor-style config and maps url to serverUrl", () => {
  const { source, config, notes } = convertConfig({
    mcpServers: {
      local: { command: "npx", args: ["-y", "some-mcp"] },
      remote: { url: "https://x.test/mcp", headers: { Authorization: "Bearer t" } },
    },
  });
  assert.equal(source, "mcpServers");
  assert.equal(config.mcpServers.remote.serverUrl, "https://x.test/mcp");
  assert.equal(config.mcpServers.remote.url, undefined);
  assert.ok(notes.some((note) => note.includes("url -> serverUrl")));
});

test("converts a VS Code config, drops inputs and notes the placeholders", () => {
  const { source, config, notes } = convertConfig({
    inputs: [{ id: "token", type: "promptString" }],
    servers: {
      http: { type: "http", url: "https://x.test/mcp", headers: { Authorization: "Bearer ${input:token}" } },
      stdio: { type: "stdio", command: "node", args: ["server.js"], envFile: ".env" },
    },
  });
  assert.equal(source, "servers (VS Code)");
  assert.equal(config.mcpServers.http.serverUrl, "https://x.test/mcp");
  assert.equal(config.mcpServers.http.type, undefined);
  assert.equal(config.mcpServers.stdio.type, undefined);
  assert.ok(notes.some((note) => note.includes("inputs")));
  assert.ok(notes.some((note) => note.includes("placeholder")));
  assert.ok(notes.some((note) => note.includes("envFile")));
});

test("warns about SSE transport and unknown types", () => {
  const { notes } = convertConfig({
    mcpServers: {
      sse: { type: "sse", url: "https://x.test/sse" },
      odd: { type: "websocket", command: "node" },
    },
  });
  assert.ok(notes.some((note) => note.includes('transport "sse"')));
  assert.ok(notes.some((note) => note.includes("unknown transport")));
});

test("throws when no server map is present", () => {
  assert.throws(() => convertConfig({ nothing: true }), /no MCP server map/);
});
