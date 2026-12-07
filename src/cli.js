import fs from "node:fs";

import { candidatePaths, loadEffectiveConfigs, readConfigFile } from "./config.js";
import { convertConfig, writeConverted } from "./convert.js";
import { runEnvironmentChecks } from "./doctor.js";
import { probeServer } from "./probe.js";
import { maskSecretsInConfig } from "./redact.js";
import { formatTable, truncate } from "./report.js";
import { summarize, validateConfig } from "./validate.js";

const USAGE = `antigravity-mcp-doctor - find, validate, probe and convert Antigravity MCP configs

Usage:
  antigravity-mcp-doctor [command] [flags]

Commands:
  find                 Show every known mcp_config.json location and whether it exists
  check                Validate the config schema (default; never runs servers)
  probe                Start each configured MCP server and run a real MCP handshake
  convert <file>       Convert a Cursor / Claude / VS Code MCP config to Antigravity format
  doctor               Check the environment (node, npx, uvx, python, config presence)
  all                  find + doctor + check

Flags:
  --config <path>      Use this config file instead of auto-discovery
  --server <name>      Probe only this server
  --timeout <seconds>  Per-server probe timeout (default 20)
  --write <path>       Write converted output to a file
  --merge              Merge into an existing --write target, keeping its entries
  --force              Allow --write to replace an existing file
  --show-secrets       Print literal env/header values instead of masking them
  --json               Machine-readable output
  -h, --help           Show this help

Safety: check/doctor/convert/find never execute a server. probe starts the
commands from your own config with their env - only run it on servers you
trust. Output is masked by default; the file written by --write keeps real
values and is created owner-only.
`;

function parseArgs(argv) {
  const options = { rest: [] };
  const takeValue = (index, flag) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} needs a value`);
    return value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--config") options.config = takeValue(index++, arg);
    else if (arg === "--json") options.json = true;
    else if (arg === "--timeout") {
      const raw = takeValue(index++, arg);
      const seconds = Number(raw);
      if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`--timeout must be a positive number of seconds, got \`${raw}\``);
      options.timeout = seconds;
    } else if (arg === "--server") options.server = takeValue(index++, arg);
    else if (arg === "--write") options.write = takeValue(index++, arg);
    else if (arg === "--merge") options.merge = true;
    else if (arg === "--force") options.force = true;
    else if (arg === "--show-secrets") options.showSecrets = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("--")) throw new Error(`unknown flag ${arg}`);
    else options.rest.push(arg);
  }
  return options;
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}

function cmdFind(options) {
  const entries = candidatePaths();
  if (options.json) return printJson(entries), 0;
  const rows = entries.map((entry) => ({
    scope: entry.scope,
    source: entry.source,
    exists: entry.exists ? "yes" : "no",
    path: entry.path,
  }));
  console.log(
    formatTable(rows, [
      { key: "scope", label: "SCOPE" },
      { key: "source", label: "SOURCE" },
      { key: "exists", label: "EXISTS" },
      { key: "path", label: "PATH" },
    ]),
  );
  console.log("\nThe official docs name the global user file and the workspace file. The app's");
  console.log('MCP UI shows the file it actually uses ("View raw config" / "Copy Config File Path").');
  return 0;
}

function cmdCheck(options) {
  const files = options.config
    ? [{ scope: "custom", source: "explicit", path: options.config, exists: true }]
    : candidatePaths().filter((entry) => entry.exists);
  if (!files.length) {
    console.log("No mcp_config.json found. Run `antigravity-mcp-doctor find` to see the known locations.");
    return 0;
  }
  let errors = 0;
  let warnings = 0;
  const results = [];
  for (const file of files) {
    let raw;
    try {
      raw = readConfigFile(file.path);
    } catch (error) {
      errors += 1;
      results.push({ file: file.path, parseError: error.message, problems: [] });
      if (!options.json) {
        console.log(`\n${file.path}`);
        console.log(`  ERROR  cannot read/parse JSON: ${error.message}`);
        console.log("         common cause: a Windows path with single backslashes, or a trailing comma");
      }
      continue;
    }
    const { problems } = validateConfig(raw);
    const counts = summarize(problems);
    errors += counts.errors;
    warnings += counts.warnings;
    results.push({ file: file.path, problems });
    if (!options.json) {
      console.log(`\n${file.path}`);
      const servers = Object.keys(raw.mcpServers || {});
      console.log(`  ${servers.length} server(s)`);
      for (const problem of problems) {
        const label = problem.severity === "error" ? "ERROR" : "WARN ";
        const where = problem.server ? `${problem.server}: ` : "";
        console.log(`  ${label}  ${where}${problem.message}`);
      }
      if (!problems.length) console.log("  OK     no schema problems");
    }
  }
  if (options.json) printJson(results);
  else console.log(`\nSummary: ${files.length} file(s), ${errors} error(s), ${warnings} warning(s)`);
  return errors ? 1 : 0;
}

async function cmdProbe(options) {
  let servers;
  let sources;
  if (options.config) {
    const raw = readConfigFile(options.config);
    servers = raw.mcpServers || {};
    sources = {};
  } else {
    const loaded = loadEffectiveConfigs();
    servers = loaded.servers;
    sources = loaded.sources;
  }
  const names = Object.keys(servers).filter((name) => !options.server || name === options.server);
  if (!names.length) {
    console.log(options.server ? `Server \`${options.server}\` is not configured.` : "No MCP servers configured.");
    return 0;
  }
  const timeoutMs = Math.min(Math.max((options.timeout || 20) * 1000, 1000), 300000);
  const outcomes = [];
  for (const name of names) {
    const outcome = await probeServer(name, servers[name], { timeoutMs });
    outcome.source = sources[name] || options.config || "";
    outcomes.push(outcome);
    if (!options.json) {
      const tools = outcome.tools == null ? "-" : String(outcome.tools);
      const tokens = outcome.tokens == null ? "-" : String(outcome.tokens);
      console.log(
        `${outcome.status.padEnd(7)} ${name} (${outcome.transport}) tools=${tools} ~tokens=${tokens} ${outcome.latencyMs ?? 0}ms`,
      );
      if (outcome.detail) console.log(`        ${truncate(outcome.detail, 200)}`);
    }
  }
  const bad = outcomes.filter((outcome) => ["FAIL", "TIMEOUT", "INVALID"].includes(outcome.status));
  if (options.json) printJson(outcomes);
  else {
    const ok = outcomes.length - bad.length;
    console.log(`\n${ok}/${outcomes.length} server(s) healthy`);
  }
  return bad.length ? 1 : 0;
}

function cmdConvert(options) {
  const file = options.rest[1];
  if (!file) throw new Error("convert needs a source file: antigravity-mcp-doctor convert <file>");
  const raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  const { source, notes, config } = convertConfig(raw);

  const printable = options.showSecrets
    ? config
    : { ...config, mcpServers: maskSecretsInConfig(config.mcpServers) };

  let written = null;
  if (options.write) {
    written = writeConverted(options.write, config, {
      merge: options.merge,
      force: options.force,
      notes,
    });
  }

  if (options.json) {
    printJson({ source, notes, config: printable, written });
  } else {
    console.log(`Detected format: ${source}`);
    for (const note of notes) console.log(`note: ${note}`);
    if (written) {
      console.log(`\nWrote ${written.servers} server(s) to ${written.path}`);
      if (!options.showSecrets) console.log("The written file keeps real values; this output is masked.");
    } else {
      console.log("\n" + JSON.stringify(printable, null, 2));
      if (!options.showSecrets) console.log("\nValues above are masked. Use --show-secrets to print them, or --write to save the real values.");
    }
  }
  return 0;
}

function cmdDoctor(options) {
  const rows = runEnvironmentChecks({ configs: candidatePaths() });
  if (options.json) return printJson(rows), 0;
  console.log(
    formatTable(rows, [
      { key: "check", label: "CHECK" },
      { key: "status", label: "STATUS" },
      { key: "detail", label: "DETAIL" },
    ]),
  );
  return 0;
}

export async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const command = options.rest[0] || "all";
  try {
    switch (command) {
      case "find":
        return cmdFind(options);
      case "check":
        return cmdCheck(options);
      case "probe":
        return await cmdProbe(options);
      case "convert":
        return cmdConvert(options);
      case "doctor":
        return cmdDoctor(options);
      case "all": {
        cmdFind(options);
        console.log("");
        cmdDoctor(options);
        console.log("");
        return cmdCheck(options);
      }
      default:
        console.error(`unknown command \`${command}\`\n\n${USAGE}`);
        return 2;
    }
  } catch (error) {
    console.error(`error: ${error.message}`);
    return 2;
  }
}
