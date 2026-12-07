/**
 * Schema and sanity checks for an Antigravity `mcp_config.json`.
 *
 * Field rules come from the official docs (antigravity.google/docs/mcp):
 * each server needs exactly one transport (`command` for stdio or
 * `serverUrl`/`url` for Streamable HTTP) and may carry args, env, cwd,
 * headers, authProviderType, oauth, disabled, enabledTools, disabledTools,
 * tools and timeoutSeconds.
 */

const STRING_ARRAY_FIELDS = ["args", "enabledTools", "disabledTools"];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateServer(name, server) {
  const problems = [];
  const add = (severity, message) => problems.push({ severity, server: name, message });

  if (!isPlainObject(server)) {
    add("error", "server entry must be an object");
    return problems;
  }

  const hasCommand = "command" in server;
  const hasUrl = "serverUrl" in server || "url" in server;
  if (hasCommand && hasUrl) {
    add("error", "specify only one transport: `command` (stdio) or `serverUrl` (remote)");
  } else if (!hasCommand && !hasUrl) {
    add("error", "missing transport: add `command` (stdio) or `serverUrl` (remote)");
  }

  if (hasCommand) {
    if (typeof server.command !== "string" || !server.command.trim()) {
      add("error", "`command` must be a non-empty string");
    } else if (server.command.includes(" ")) {
      add("warning", "`command` contains a space; it is one executable token, not a shell line (use `args`)");
    }
  }

  const urlValue = server.serverUrl ?? server.url;
  if (hasUrl) {
    if (typeof urlValue !== "string" || !isHttpUrl(urlValue)) {
      add("error", "`serverUrl` must be an absolute http(s) URL");
    } else {
      const parsed = new URL(urlValue);
      const host = parsed.hostname;
      if (urlValue.startsWith("http:") && host !== "localhost" && host !== "127.0.0.1" && host !== "::1") {
        add("warning", "remote server uses plain http; prefer https outside localhost");
      }
      if (parsed.username || parsed.password) {
        add("warning", "`serverUrl` embeds credentials; they are stored as plain text in this file");
      }
    }
    if ("url" in server && "serverUrl" in server) {
      add("error", "both `url` and `serverUrl` are set; remove one");
    } else if ("url" in server) {
      add("warning", "`url` is an alias of `serverUrl`; prefer `serverUrl`");
    }
  }

  if ("url" in server && hasCommand) {
    add("error", "`url` cannot be combined with `command`");
  }

  for (const field of STRING_ARRAY_FIELDS) {
    if (!(field in server)) continue;
    const value = server[field];
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      add("error", `\`${field}\` must be an array of strings`);
    }
  }

  if ("env" in server) {
    if (!isPlainObject(server.env)) {
      add("error", "`env` must be an object");
    } else {
      for (const [key, value] of Object.entries(server.env)) {
        if (typeof value !== "string") add("error", `\`env.${key}\` must be a string`);
        if (typeof value === "string" && /\$\{[^}]+\}/.test(value)) {
          add("warning", `\`env.${key}\` holds a \${...} placeholder; Antigravity does not document placeholder expansion`);
        }
        if (typeof value === "string" && /%[A-Za-z_][A-Za-z0-9_]*%/.test(value)) {
          add("warning", `\`env.${key}\` holds a %VAR% reference; it is only expanded by cmd.exe, not by Antigravity's env object`);
        }
      }
    }
  }

  if ("headers" in server) {
    if (!isPlainObject(server.headers)) {
      add("error", "`headers` must be an object");
    } else {
      for (const [key, value] of Object.entries(server.headers)) {
        if (typeof value !== "string") add("error", `\`headers.${key}\` must be a string`);
        if (/^authorization$/i.test(key) && typeof value === "string" && !value.includes("${")) {
          add("warning", "`headers.Authorization` holds a literal secret; protect the config file's permissions");
        }
      }
    }
  }

  if ("cwd" in server) {
    if (typeof server.cwd !== "string" || !server.cwd.trim()) {
      add("error", "`cwd` must be a non-empty string");
    } else if (!/^(?:[A-Za-z]:[\\/]|\/|~)/.test(server.cwd)) {
      add("warning", "`cwd` is relative; Antigravity may resolve it against the app folder rather than your project");
    }
  }

  if ("timeoutSeconds" in server && (typeof server.timeoutSeconds !== "number" || Number.isNaN(server.timeoutSeconds))) {
    add("error", "`timeoutSeconds` must be a number (0 keeps defaults, negative disables)");
  }

  if ("disabled" in server && typeof server.disabled !== "boolean") {
    add("error", "`disabled` must be a boolean");
  }

  const enabled = Array.isArray(server.enabledTools) ? server.enabledTools : null;
  const disabled = Array.isArray(server.disabledTools) ? server.disabledTools : [];
  if (enabled && disabled.length) {
    const overlap = enabled.filter((tool) => disabled.includes(tool));
    if (overlap.length) {
      add("warning", `tool(s) both enabled and disabled: ${overlap.join(", ")} (disabled wins)`);
    }
  }

  if ("tools" in server) {
    if (!isPlainObject(server.tools)) {
      add("error", "`tools` must be an object keyed by tool name");
    } else {
      for (const [toolName, settings] of Object.entries(server.tools)) {
        if (!isPlainObject(settings)) {
          add("error", `\`tools.${toolName}\` must be an object`);
          continue;
        }
        if ("eager" in settings && typeof settings.eager !== "boolean") {
          add("error", `\`tools.${toolName}.eager\` must be a boolean`);
        }
        if ("background" in settings && !["off", "always"].includes(settings.background)) {
          add("error", `\`tools.${toolName}.background\` must be "off" or "always"`);
        }
        if (settings.eager === true && enabled && !enabled.includes(toolName)) {
          add("warning", `\`tools.${toolName}\` is eager but missing from enabledTools, so it stays hidden`);
        }
        if (settings.eager === true && disabled.includes(toolName)) {
          add("warning", `\`tools.${toolName}\` is eager but disabled, so it stays hidden`);
        }
      }
    }
  }

  if ("oauth" in server) {
    if (!isPlainObject(server.oauth) || typeof server.oauth.clientId !== "string") {
      add("error", "`oauth` must be an object with a string `clientId`");
    }
  }

  if ("authProviderType" in server && server.authProviderType !== "google_credentials") {
    add("warning", `unknown authProviderType \`${server.authProviderType}\`; only "google_credentials" is documented`);
  }

  return problems;
}

export function validateConfig(raw) {
  const problems = [];
  const add = (severity, message) => problems.push({ severity, server: null, message });

  if (!isPlainObject(raw)) {
    add("error", "root must be a JSON object");
    return { problems, servers: {} };
  }

  if (!("mcpServers" in raw)) {
    const hint = Object.keys(raw).find((key) => ["servers", "mcp_servers", "mcpServers.json"].includes(key));
    add(
      "error",
      hint
        ? `missing \`mcpServers\`; found \`${hint}\` - run \`convert\` to rewrite it for Antigravity`
        : "missing `mcpServers` object",
    );
    return { problems, servers: {} };
  }

  if (!isPlainObject(raw.mcpServers)) {
    add("error", "`mcpServers` must be an object keyed by server name");
    return { problems, servers: {} };
  }

  const knownRoot = new Set(["mcpServers", "$schema"]);
  for (const key of Object.keys(raw)) {
    if (!knownRoot.has(key)) add("warning", `unknown root key \`${key}\` (ignored by Antigravity)`);
  }

  const servers = raw.mcpServers;
  const signatures = new Map();
  for (const [name, server] of Object.entries(servers)) {
    problems.push(...validateServer(name, server));
    if (!isPlainObject(server)) continue;
    const signature = JSON.stringify([server.command, server.args, server.serverUrl]);
    if (signatures.has(signature)) {
      add("warning", `servers \`${signatures.get(signature)}\` and \`${name}\` look like duplicates`);
    } else {
      signatures.set(signature, name);
    }
  }

  if (Object.keys(servers).length === 0) add("warning", "no MCP servers configured");

  return { problems, servers };
}

export function summarize(problems) {
  return {
    errors: problems.filter((problem) => problem.severity === "error").length,
    warnings: problems.filter((problem) => problem.severity === "warning").length,
  };
}
