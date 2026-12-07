import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { candidatePaths, loadEffectiveConfigs } from "../src/config.js";

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "agy-mcp-home-"));
}

test("candidatePaths lists documented locations and flags existing files", () => {
  const home = tempHome();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "agy-mcp-cwd-"));
  const globalFile = path.join(home, ".gemini", "config", "mcp_config.json");
  fs.mkdirSync(path.dirname(globalFile), { recursive: true });
  fs.writeFileSync(globalFile, '{"mcpServers": {}}');

  const entries = candidatePaths({ home, cwd, platform: "win32", env: { APPDATA: path.join(home, "AppData", "Roaming") } });
  const bySource = Object.fromEntries(entries.map((entry) => [entry.source, entry]));

  assert.equal(bySource["official-docs"].exists, true);
  assert.equal(bySource["app-data"].exists, false);
  assert.equal(bySource.workspace.exists, false);
  assert.ok(bySource["official-docs"].path.endsWith(path.join(".gemini", "config", "mcp_config.json")));
  assert.ok(bySource.workspace.path.endsWith(path.join(".agents", "mcp_config.json")));
});

test("loadEffectiveConfigs merges workspace over global and records sources", () => {
  const home = tempHome();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "agy-mcp-cwd-"));
  const globalFile = path.join(home, ".gemini", "config", "mcp_config.json");
  const workspaceFile = path.join(cwd, ".agents", "mcp_config.json");
  fs.mkdirSync(path.dirname(globalFile), { recursive: true });
  fs.mkdirSync(path.dirname(workspaceFile), { recursive: true });
  fs.writeFileSync(
    globalFile,
    JSON.stringify({ mcpServers: { shared: { command: "node", args: ["global.js"] }, onlyGlobal: { command: "node" } } }),
  );
  fs.writeFileSync(
    workspaceFile,
    JSON.stringify({ mcpServers: { shared: { command: "node", args: ["workspace.js"] } } }),
  );

  const loaded = loadEffectiveConfigs({ home, cwd, platform: "linux", env: {} });
  assert.deepEqual(loaded.servers.shared.args, ["workspace.js"]);
  assert.ok(loaded.servers.onlyGlobal);
  assert.equal(loaded.sources.shared, workspaceFile);
  assert.equal(loaded.sources.onlyGlobal, globalFile);
});
