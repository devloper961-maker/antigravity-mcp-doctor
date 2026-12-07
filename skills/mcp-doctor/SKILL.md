---
name: mcp-doctor
description: >-
  Diagnose Google Antigravity MCP servers: locate mcp_config.json, validate the
  schema, run a real initialize/tools/list handshake, and migrate Cursor, Claude
  Desktop or VS Code configs. Use when MCP tools are missing, a server shows
  initialize: EOF, spawn failed, EINVAL, ENOENT or ECONNREFUSED, prompts hang,
  or the user asks to check, probe, convert or debug MCP configuration.
license: MIT
compatibility: Node.js 18.17 or newer (the CLI is bundled in this skill; no install step)
---

# MCP Config Doctor

Use this skill whenever an Antigravity MCP server fails to start, disappears from
the tool list, hangs a prompt, or needs to be migrated from another editor.

Run the bundled CLI from **this skill directory** (paths below are relative to
`skills/mcp-doctor/`). Use the user's terminal working directory as `cwd` so the
workspace config is discovered.

## 1. See what is configured

```bash
node scripts/doctor.mjs find
node scripts/doctor.mjs doctor
```

`find` lists every known config location and whether it exists. The Antigravity
UI is authoritative: **Customizations -> MCP Servers -> Copy Config File Path**.
If the real file is elsewhere, pass `--config <path>` to every command.

## 2. Validate before running anything

```bash
node scripts/doctor.mjs check
node scripts/doctor.mjs check --json
```

This never starts a server. It reports one-transport violations, wrong field
types, duplicate servers, hidden eager tools, `${...}` / `%VAR%` placeholders,
relative `cwd`, credentials in `serverUrl`, and literal secrets.

## 3. Live-probe the servers

```bash
node scripts/doctor.mjs probe --server <name> --timeout 30
```

`probe` **executes the command from the user's config with its env**. Ask before
probing a config the user has not reviewed. For a shared or cloned repository,
inspect `mcp_config.json` first and prefer `check`.

Statuses: `OK` (handshake succeeded), `FAIL` (spawn/exit/JSON-RPC error),
`TIMEOUT` (no complete handshake), `AUTH` (HTTP 401/403 - sign in through
Antigravity or add headers), `SKIP` (disabled), `INVALID` (bad entry).

## 4. Migrate a config

Print a converted config (secrets masked by default):

```bash
node scripts/doctor.mjs convert cursor-mcp.json
```

Write it deliberately:

```bash
node scripts/doctor.mjs convert cursor-mcp.json --write <path> --merge
node scripts/doctor.mjs convert cursor-mcp.json --write <path> --force
```

`--write` refuses to replace an existing file without `--merge` or `--force`.
The written file contains real secret values and is created owner-only - treat
it as sensitive. Never pass `--show-secrets` unless the user explicitly asks for
the values in the transcript.

## Interpreting common failures

| Symptom | Likely cause | Next step |
|---|---|---|
| `spawn failed: ENOENT` | command not on PATH for the Antigravity process | `doctor`; use an absolute path or install the runtime |
| `spawn failed: EINVAL` (Windows) | `.cmd`/`.bat` shim launched without a shell | probe with this tool (it quotes the shim safely) |
| `initialize: EOF` | server crashed on startup | re-probe and read the `stderr:` tail |
| `TIMEOUT` | server waiting on auth, network, or input | longer `--timeout`, check `AUTH`, inspect server logs |
| Tools missing but server `OK` | hidden `tools.*.eager` entries or tool limits | `check` for eager-tool warnings |
| Config edits ignored | wrong file (UI shows another path) | `find`, then `--config` the path from the UI |

Do not claim a server is healthy unless `probe` returned `OK`; `check` only
proves the file is well-formed.
