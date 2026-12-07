import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { MAX_CONFIG_BYTES, readConfigFile } from "../src/config.js";
import { convertConfig, writeConverted } from "../src/convert.js";
import { isSecretKey, maskConfig, maskSecretsInConfig, redact } from "../src/redact.js";

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "agy-harden-"));
}

test("redact removes common token shapes but leaves prose alone", () => {
  assert.match(redact("Authorization: Bearer abcdefghijklmnop"), /Bearer <redacted>/);
  assert.match(redact("token ghp_abcdefghijklmnopqrstuvwxyz0123"), /gh\*_<redacted>/);
  assert.match(redact("key sk-abcdefghijklmnop"), /sk-<redacted>/);
  assert.match(redact("google AIzaSyAbcdefghijklmnopqrstuv"), /AIza<redacted>/);
  assert.match(redact("jwt eyJhbGciOi.eyJzdWIiOi.SflKxwRJ"), /<jwt redacted>/);
  assert.equal(redact("server exited with code 3"), "server exited with code 3");
});

test("maskSecretsInConfig hides env/header secrets and URL credentials only", () => {
  const masked = maskSecretsInConfig({
    github: {
      command: "npx",
      args: ["-y", "server-github"],
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: "ghp_realtokenvalue", LOG_LEVEL: "debug" },
    },
    remote: {
      serverUrl: "https://user:pass@example.test/mcp",
      headers: { Authorization: "Bearer literal", "X-Api-Version": "2" },
    },
  });
  assert.equal(masked.github.env.GITHUB_PERSONAL_ACCESS_TOKEN, "<redacted>");
  assert.equal(masked.github.env.LOG_LEVEL, "debug");
  assert.deepEqual(masked.github.args, ["-y", "server-github"]);
  assert.equal(masked.remote.headers.Authorization, "<redacted>");
  assert.equal(masked.remote.headers["X-Api-Version"], "2");
  assert.equal(masked.remote.serverUrl, "https://<redacted>@example.test/mcp");
  assert.equal(isSecretKey("SUPABASE_SERVICE_ROLE_KEY"), true);
  assert.equal(isSecretKey("TIMEOUT_SECONDS"), false);
  assert.equal(maskConfig({ TOKEN: "abc" }).TOKEN, "<redacted>");
});

test("convert preserves a server literally named __proto__", () => {
  const { config } = convertConfig(
    JSON.parse(
      '{"mcpServers":{"__proto__":{"command":"node","args":["x.js"]},"normal":{"command":"node"}}}',
    ),
  );
  assert.deepEqual(Object.keys(config.mcpServers).sort(), ["__proto__", "normal"]);
  assert.equal(Object.getPrototypeOf(config.mcpServers), Object.prototype);
  assert.equal(config.mcpServers.__proto__.command, "node");
});

test("convert reports dropped keys instead of losing them silently", () => {
  const { notes } = convertConfig({
    mcpServers: { cursorish: { command: "node", alwaysAllow: ["read"] } },
  });
  assert.ok(notes.some((note) => note.includes("dropped unsupported key `alwaysAllow`")));
});

test("writeConverted refuses to clobber unless --merge or --force", () => {
  const dir = tempDir();
  const target = path.join(dir, "mcp_config.json");
  fs.writeFileSync(target, JSON.stringify({ mcpServers: { existing: { command: "node" } } }));

  assert.throws(
    () => writeConverted(target, { mcpServers: { added: { command: "node" } } }),
    /already exists/,
  );
  assert.equal(fs.readFileSync(target, "utf8").includes("existing"), true);

  const notes = [];
  const merged = writeConverted(target, { mcpServers: { added: { command: "node" } } }, { merge: true, notes });
  assert.equal(merged.existed, true);
  const saved = JSON.parse(fs.readFileSync(target, "utf8"));
  assert.deepEqual(Object.keys(saved.mcpServers).sort(), ["added", "existing"]);
  assert.ok(notes.some((note) => note.includes("added")) === false);

  writeConverted(target, { mcpServers: { only: { command: "node" } } }, { force: true });
  const forced = JSON.parse(fs.readFileSync(target, "utf8"));
  assert.deepEqual(Object.keys(forced.mcpServers), ["only"]);
});

test("writeConverted creates missing parent directories", () => {
  const dir = tempDir();
  const target = path.join(dir, "nested", "deeper", "mcp_config.json");
  writeConverted(target, { mcpServers: {} });
  assert.equal(fs.existsSync(target), true);
});

test("readConfigFile refuses oversized files", () => {
  const dir = tempDir();
  const target = path.join(dir, "huge.json");
  fs.writeFileSync(target, Buffer.alloc(MAX_CONFIG_BYTES + 1, 0x20));
  assert.throws(() => readConfigFile(target), /refusing to parse/);
});
