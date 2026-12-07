import fs from "node:fs";
import path from "node:path";

/**
 * Convert Cursor / Claude Desktop / VS Code MCP configs to Antigravity's
 * `mcp_config.json` shape.
 *
 * Antigravity fields are documented at antigravity.google/docs/mcp. VS Code's
 * `inputs` and `${input:...}` placeholders are not part of that schema, so they
 * are reported instead of silently copied. Unknown keys are reported too - a
 * silent drop is how `alwaysAllow`-style settings disappear without warning.
 */

const ANTIGRAVITY_KEYS = new Set([
  "command",
  "serverUrl",
  "args",
  "env",
  "cwd",
  "headers",
  "authProviderType",
  "oauth",
  "disabled",
  "enabledTools",
  "disabledTools",
  "tools",
  "timeoutSeconds",
]);

/** Keys consumed by the converter itself, not copied and not reported. */
const HANDLED_KEYS = new Set([...ANTIGRAVITY_KEYS, "type", "url", "envFile"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function convertServer(name, server, notes) {
  if (!isPlainObject(server)) {
    notes.push(`${name}: skipped, entry is not an object`);
    return null;
  }
  const entries = [];
  for (const [key, value] of Object.entries(server)) {
    if (ANTIGRAVITY_KEYS.has(key)) entries.push([key, value]);
    else if (!HANDLED_KEYS.has(key)) notes.push(`${name}: dropped unsupported key \`${key}\``);
  }
  // Object.fromEntries defines own properties, so a server literally named
  // `__proto__` survives instead of mutating the prototype.
  const out = Object.fromEntries(entries);

  const type = typeof server.type === "string" ? server.type.toLowerCase() : "";
  if (type === "sse") {
    notes.push(`${name}: transport "sse" is not supported by Antigravity; use Streamable HTTP ("http")`);
  } else if (type && type !== "stdio" && type !== "http" && type !== "streamable-http") {
    notes.push(`${name}: unknown transport type "${server.type}"`);
  }

  if (!out.serverUrl && typeof server.url === "string") {
    out.serverUrl = server.url;
    notes.push(`${name}: url -> serverUrl`);
  }
  if (out.serverUrl && out.command) {
    notes.push(`${name}: both command and serverUrl present; Antigravity accepts only one`);
  }

  if (server.envFile) {
    notes.push(`${name}: envFile is not supported by Antigravity; inline the variables in env`);
  }
  for (const [field, value] of Object.entries({ env: server.env, headers: server.headers })) {
    if (!isPlainObject(value)) continue;
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === "string" && /\$\{(?:input|env|workspaceFolder):[^}]+\}/.test(item)) {
        notes.push(
          `${name}: ${field}.${key} uses a \${...} placeholder; Antigravity does not document expansion - replace it with a literal value`,
        );
      }
    }
  }
  return out;
}

export function convertConfig(raw) {
  const notes = [];
  let source = null;
  let servers = null;

  if (isPlainObject(raw) && isPlainObject(raw.mcpServers)) {
    source = "mcpServers";
    servers = raw.mcpServers;
  } else if (isPlainObject(raw) && isPlainObject(raw.servers)) {
    source = "servers (VS Code)";
    servers = raw.servers;
    if (Array.isArray(raw.inputs) && raw.inputs.length) {
      notes.push(`inputs: ${raw.inputs.length} input definition(s) dropped; Antigravity has no input substitution`);
    }
  } else if (isPlainObject(raw) && isPlainObject(raw.mcp_servers)) {
    source = "mcp_servers";
    servers = raw.mcp_servers;
  }

  if (!servers) {
    throw new Error("no MCP server map found (expected mcpServers, servers or mcp_servers)");
  }

  const converted = [];
  for (const [name, server] of Object.entries(servers)) {
    const out = convertServer(name, server, notes);
    if (out) converted.push([name, out]);
  }

  return {
    source,
    notes,
    config: { mcpServers: Object.fromEntries(converted) },
  };
}

/**
 * Write a converted config.
 *
 * Refuses to clobber an existing file unless the caller asked for `--merge` or
 * `--force`: `--write` is one typo away from replacing the config Antigravity
 * is reading. The file holds any literal tokens copied from the source, so it
 * is created owner-read/write where the OS honours the mode.
 */
export function writeConverted(target, config, { merge = false, force = false, notes = [] } = {}) {
  const resolved = path.resolve(target);
  const exists = fs.existsSync(resolved);
  if (exists && !merge && !force) {
    throw new Error(`${target} already exists; pass --merge to keep its entries or --force to overwrite it`);
  }

  let final = config;
  if (merge && exists) {
    const existing = JSON.parse(fs.readFileSync(resolved, "utf8").replace(/^\uFEFF/, ""));
    const current = Object.fromEntries(Object.entries(existing.mcpServers || {}));
    for (const [name, server] of Object.entries(config.mcpServers)) {
      if (Object.hasOwn(current, name)) {
        notes.push(`${name}: already present in ${target}, kept the existing entry`);
      } else {
        current[name] = server;
      }
    }
    final = { ...existing, mcpServers: current };
  }

  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(final, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  return { path: resolved, existed: exists, servers: Object.keys(config.mcpServers).length };
}
