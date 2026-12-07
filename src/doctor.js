import fs from "node:fs";
import path from "node:path";

import { resolveExecutable } from "./probe.js";

/** Environment checks that explain most "initialize: EOF" failures. */
export function runEnvironmentChecks({ env = process.env, platform = process.platform, configs } = {}) {
  const rows = [];

  for (const command of ["node", "npx", "uvx", "python", "pipx"]) {
    const resolved = resolveExecutable(command, { env, platform });
    const found = commandOnPath(command, env, platform);
    rows.push({
      check: command,
      status: found ? "OK" : "MISSING",
      detail: found
        ? resolved.note || "on PATH"
        : `${resolved.note || "not on PATH"} - install it or use an absolute path in mcp_config.json`,
    });
  }

  if (configs) {
    const existing = configs.filter((entry) => entry.exists);
    if (!existing.length) {
      rows.push({
        check: "mcp_config.json",
        status: "MISSING",
        detail: "no known config file found; create one from the Antigravity MCP docs",
      });
    } else {
      const duplicates = existing.filter((entry) => entry.source !== "workspace");
      rows.push({
        check: "mcp_config.json",
        status: duplicates.length > 1 ? "WARN" : "OK",
        detail: `${existing.length} file(s) found: ${existing.map((entry) => entry.source).join(", ")}${
          duplicates.length > 1 ? " - multiple global candidates; Antigravity reads the one its UI shows" : ""
        }`,
      });
    }
  }

  return rows;
}

function commandOnPath(command, env, platform) {
  const dirs = (env.PATH || env.Path || "").split(path.delimiter).filter(Boolean);
  const extensions =
    platform === "win32" ? (env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean) : [""];
  for (const dir of dirs) {
    const cleanDir = dir.replace(/^"|"$/g, "");
    for (const extension of extensions) {
      const candidate = path.join(cleanDir, command + extension);
      if (fs.existsSync(candidate)) return true;
      if (platform === "win32") {
        const lower = path.join(cleanDir, command + extension.toLowerCase());
        if (fs.existsSync(lower)) return true;
      }
    }
  }
  return false;
}
