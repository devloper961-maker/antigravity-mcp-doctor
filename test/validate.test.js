import assert from "node:assert/strict";
import { test } from "node:test";

import { summarize, validateConfig } from "../src/validate.js";

function messages(problems) {
  return problems.map((problem) => `${problem.severity}:${problem.server || "-"}:${problem.message}`);
}

test("accepts a valid stdio + remote config", () => {
  const { problems } = validateConfig({
    mcpServers: {
      local: { command: "node", args: ["server.js"], env: { TOKEN: "abc" }, timeoutSeconds: 60 },
      remote: { serverUrl: "https://api.example.com/mcp", headers: { "X-Api-Version": "1" } },
    },
  });
  assert.deepEqual(problems, []);
});

test("rejects a server with no transport or two transports", () => {
  const none = validateConfig({ mcpServers: { broken: { args: [] } } });
  assert.ok(messages(none.problems).some((line) => line.includes("missing transport")));

  const both = validateConfig({ mcpServers: { broken: { command: "node", serverUrl: "https://x.test/mcp" } } });
  assert.ok(messages(both.problems).some((line) => line.includes("only one transport")));
});

test("hints at convert when the root key is `servers`", () => {
  const { problems } = validateConfig({ servers: { x: { command: "node" } } });
  assert.ok(messages(problems).some((line) => line.includes("run `convert`")));
});

test("warns about url alias, placeholders, relative cwd and hidden eager tools", () => {
  const { problems } = validateConfig({
    mcpServers: {
      remote: { url: "https://x.test/mcp", headers: { Authorization: "Bearer literal-secret" } },
      weird: {
        command: "node",
        cwd: "relative/dir",
        env: { TOKEN: "${env:TOKEN}" },
        enabledTools: ["a"],
        disabledTools: ["a"],
        tools: { b: { eager: true } },
      },
    },
  });
  const lines = messages(problems);
  assert.ok(lines.some((line) => line.includes("alias of `serverUrl`")));
  assert.ok(lines.some((line) => line.includes("placeholder")));
  assert.ok(lines.some((line) => line.includes("cwd") && line.includes("relative")));
  assert.ok(lines.some((line) => line.includes("both enabled and disabled")));
  assert.ok(lines.some((line) => line.includes("missing from enabledTools")));
  assert.ok(lines.some((line) => line.includes("literal secret")));
});

test("rejects wrong field types", () => {
  const { problems } = validateConfig({
    mcpServers: {
      bad: { command: "node", args: "not-an-array", env: { A: 1 }, timeoutSeconds: "soon", tools: { t: { background: "sometimes" } } },
    },
  });
  const lines = messages(problems);
  assert.ok(lines.some((line) => line.includes("`args` must be an array")));
  assert.ok(lines.some((line) => line.includes("env.A")));
  assert.ok(lines.some((line) => line.includes("timeoutSeconds")));
  assert.ok(lines.some((line) => line.includes("background")));
});

test("warns about duplicate-looking servers and counts severities", () => {
  const { problems } = validateConfig({
    mcpServers: {
      one: { command: "npx", args: ["-y", "pkg"] },
      two: { command: "npx", args: ["-y", "pkg"] },
    },
  });
  assert.ok(messages(problems).some((line) => line.includes("look like duplicates")));
  const counts = summarize(problems);
  assert.equal(counts.errors, 0);
  assert.equal(counts.warnings, 1);
});

test("warns about credentials in serverUrl and %VAR% env references", () => {
  const { problems } = validateConfig({
    mcpServers: {
      remote: { serverUrl: "https://user:secret@example.test/mcp" },
      envish: { command: "node", env: { TOKEN: "%GITHUB_TOKEN%" } },
    },
  });
  const lines = messages(problems);
  assert.ok(lines.some((line) => line.includes("embeds credentials")));
  assert.ok(lines.some((line) => line.includes("%VAR% reference")));
});
