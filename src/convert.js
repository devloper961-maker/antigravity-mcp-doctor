/**
 * Convert Cursor / Claude Desktop / VS Code MCP configs to Antigravity's
 * `mcp_config.json` shape.
 *
 * Antigravity fields are documented at antigravity.google/docs/mcp. VS Code's
 * `inputs` and `${input:...}` placeholders are not part of that schema, so they
 * are reported instead of silently copied.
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

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function convertServer(name, server, notes) {
  if (!isPlainObject(server)) {
    notes.push(`${name}: skipped, entry is not an object`);
    return null;
  }
  const out = {};
  for (const [key, value] of Object.entries(server)) {
    if (ANTIGRAVITY_KEYS.has(key)) out[key] = value;
  }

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
  delete out.url;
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
        notes.push(`${name}: ${field}.${key} uses a \${...} placeholder; Antigravity does not document expansion - replace it with a literal value`);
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

  const converted = {};
  for (const [name, server] of Object.entries(servers)) {
    const out = convertServer(name, server, notes);
    if (out) converted[name] = out;
  }

  return {
    source,
    notes,
    config: { mcpServers: converted },
  };
}
