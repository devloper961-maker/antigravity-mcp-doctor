import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Known locations for Antigravity MCP configuration.
 *
 * Verified against the official docs (antigravity.google/docs/mcp), which name
 * the global user file `~/.gemini/config/mcp_config.json` and the workspace file
 * `.agents/mcp_config.json`, and against several vendor install guides that point
 * at `~/.gemini/antigravity/mcp_config.json` ("View raw config" in the app).
 * A third-party guide's `%APPDATA%\Antigravity\mcp.json` path is listed as
 * "legacy-guide" because at least one report says that path does not exist.
 */
export function candidatePaths({
  cwd = process.cwd(),
  home = os.homedir(),
  platform = process.platform,
  env = process.env,
} = {}) {
  const entries = [
    {
      scope: "global",
      source: "official-docs",
      path: path.join(home, ".gemini", "config", "mcp_config.json"),
    },
    {
      scope: "global",
      source: "app-data",
      path: path.join(home, ".gemini", "antigravity", "mcp_config.json"),
    },
    {
      scope: "workspace",
      source: "workspace",
      path: path.join(cwd, ".agents", "mcp_config.json"),
    },
  ];

  if (platform === "win32") {
    const appData = env.APPDATA || path.join(home, "AppData", "Roaming");
    entries.push({
      scope: "global",
      source: "legacy-guide",
      path: path.join(appData, "Antigravity", "mcp.json"),
    });
  } else if (platform === "darwin") {
    entries.push({
      scope: "global",
      source: "legacy-guide",
      path: path.join(home, "Library", "Application Support", "Antigravity", "mcp.json"),
    });
  } else {
    entries.push({
      scope: "global",
      source: "legacy-guide",
      path: path.join(home, ".config", "antigravity", "mcp.json"),
    });
  }

  return entries.map((entry) => ({
    ...entry,
    exists: fs.existsSync(entry.path),
  }));
}

/** A real mcp_config.json is a few KiB; refuse anything that could be a trap. */
export const MAX_CONFIG_BYTES = 2 * 1024 * 1024;

export function readConfigFile(file) {
  const stats = fs.statSync(file);
  if (stats.size > MAX_CONFIG_BYTES) {
    throw new Error(`file is ${stats.size} bytes; refusing to parse more than ${MAX_CONFIG_BYTES} bytes`);
  }
  const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(text);
}

/**
 * Collect every existing config file and merge their servers for inspection.
 * Workspace entries win over global ones when a name repeats; the real
 * precedence between files is Antigravity's, and this merge is only a
 * best-effort view. `sources` keeps the origin of every server.
 */
export function loadEffectiveConfigs(options = {}) {
  const candidates = candidatePaths(options).filter((entry) => entry.exists);
  const files = [];
  const servers = new Map();
  const sources = new Map();

  for (const entry of candidates) {
    let raw;
    try {
      raw = readConfigFile(entry.path);
    } catch (error) {
      files.push({ ...entry, error: error.message });
      continue;
    }
    files.push({ ...entry, error: null });
    const map = raw && typeof raw.mcpServers === "object" && raw.mcpServers ? raw.mcpServers : {};
    for (const [name, server] of Object.entries(map)) {
      servers.set(name, server);
      sources.set(name, entry.path);
    }
  }

  return { files, servers: Object.fromEntries(servers), sources: Object.fromEntries(sources) };
}
