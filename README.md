# antigravity-mcp-doctor

Find, validate, live-probe and convert MCP server configs for [Google Antigravity](https://antigravity.google).

Zero dependencies. Node.js 18+.

## Why

Antigravity MCP setup is a recurring source of confusion:

- *"Manually configuring MCP for Antigravity is a disaster"* - [r/google_antigravity](https://www.reddit.com/r/google_antigravity/comments/1qcq8ay/manually_configuring_mcp_for_antigravity_is_a/)
- *"Error: calling 'initialize': EOF"* on Windows with verified paths - [r/google_antigravity](https://reddit.com/r/google_antigravity/comments/1prheva/help_antigravity_mcp_server_initialize_eof_error)
- *"exec: npx: executable file not found in $PATH"* - [r/google_antigravity](https://www.reddit.com/r/google_antigravity/comments/1siyhte/mcp_error_how_fix_this_error_exec_npx_executable/)
- Figma MCP `ECONNREFUSED` then `initialize: EOF` - [r/google_antigravity](https://www.reddit.com/r/google_antigravity/comments/1qlwurx/error_while_installing_figma_dev_mode_mcp_in)
- Supabase MCP `ERR_MODULE_NOT_FOUND` on Windows - [r/Supabase](https://www.reddit.com/r/Supabase/comments/1risoru/supabase_mcp_server_failing_with_err_module_not/)
- An offline or hanging MCP server blocking every prompt - [r/google_antigravity](https://reddit.com/r/google_antigravity/comments/1vk50tm/immediate_help_needed)
- *"Remove MCP access and everything works fine again"* - [r/Bard](https://www.reddit.com/r/Bard/comments/1ph6g7d/comment/ntcnwrr)

This tool answers: **which file is Antigravity reading, is it valid, and does each server actually start and speak MCP?**

## Commands

| Command | Runs servers? | What it does |
|---|---|---|
| `find` | no | Lists every known config location and whether it exists |
| `check` | no | Validates JSON + schema: one transport per server, field types, duplicate entries, hidden eager tools, placeholder vars, relative `cwd`, literal secrets |
| `probe` | **yes** | Starts each server exactly as Antigravity would (command, args, env, cwd) and runs a real MCP `initialize` + `tools/list` handshake with a timeout; reports tool count, approximate schema tokens and latency |
| `convert <file>` | no | Rewrites Cursor / Claude Desktop / VS Code MCP configs into Antigravity's `mcpServers` shape |
| `doctor` | no | Checks `node`, `npx`, `uvx`, `python`, `pipx` on PATH and config presence |
| `all` | no | `find` + `doctor` + `check` (default) |

Flags: `--config <path>`, `--server <name>`, `--timeout <seconds>`, `--write <path>`, `--merge`, `--json`.

## Install

Not published to npm yet. Run it straight from this repo:

```bash
npx github:devloper961-maker/antigravity-mcp-doctor find
npx github:devloper961-maker/antigravity-mcp-doctor check
npx github:devloper961-maker/antigravity-mcp-doctor probe
```

Or clone and run `node bin/cli.js <command>`.

## Examples

```
> antigravity-mcp-doctor probe
OK      github (stdio) tools=31 ~tokens=6200 812ms
        github-mcp v0.3.1 | resolved npx -> npx.cmd
FAIL    redis (stdio) tools=- ~tokens=- 27ms
        spawn failed: ENOENT | `npx` not found on PATH
AUTH    docs (remote) tools=- ~tokens=- 95ms
        HTTP 401 - authenticate in Antigravity (OAuth) or add headers
SKIP    playwright (-) tools=- ~tokens=- 0ms
        disabled in config

2/4 server(s) healthy
```

`check`:
```
C:\Users\me\.gemini\config\mcp_config.json
  2 server(s)
  ERROR  figma: `serverUrl` must be an absolute http(s) URL
  WARN   supabase: `env.SUPABASE_TOKEN` holds a ${...} placeholder; Antigravity does not document placeholder expansion
```

`convert cursor-mcp.json --write ~/.gemini/config/mcp_config.json --merge` keeps existing entries and notes every server it adds.

## Config locations

| Scope | Path | Source |
|---|---|---|
| global | `~/.gemini/config/mcp_config.json` | official docs |
| workspace | `<project>/.agents/mcp_config.json` | official docs |
| global | `~/.gemini/antigravity/mcp_config.json` | app-data path used by vendor install guides |
| global | `%APPDATA%\Antigravity\mcp.json` (Windows), `~/Library/Application Support/Antigravity/mcp.json` (macOS), `~/.config/antigravity/mcp.json` (Linux) | third-party guide; at least one report says the path is wrong - treat as legacy |

The Antigravity UI is authoritative: **Customizations -> MCP Servers -> Copy Config File Path** (or **View raw config**). If your file is elsewhere, pass `--config`.

## Safety

- `probe` executes the commands in your own config, with their env. Only run it on servers you trust, exactly as you would trust Antigravity to start them.
- `check`, `doctor`, `convert` and `find` never execute a server.
- The probe never writes to your config. `convert --write` is the only command that writes, and only to the path you pass.

## Limitations

- It diagnoses; it does not patch the Antigravity IDE or its backend. Quota/429 errors, IDE crashes and update breakage are Google-side and out of scope.
- Remote probing reports `AUTH` for OAuth-protected servers instead of performing the browser login for you.
- Tool token estimates are `JSON length / 4`, a rough proxy, not a tokenizer.
- Antigravity's `agy mcp` CLI already manages servers from the terminal; this tool focuses on validation, live probing and migration from other editors.
- Merged view when both global and workspace files exist assumes workspace-over-global precedence for duplicate names; the actual precedence is Antigravity's.

## Development

```bash
node --test     # 21 tests: schema, conversion, probing (stdio + HTTP/SSE), config discovery
```

MIT licensed.
