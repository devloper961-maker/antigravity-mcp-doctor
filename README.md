# antigravity-mcp-doctor

Find, validate, live-probe and convert MCP server configs for [Google Antigravity](https://antigravity.google).

Zero dependencies. Node.js 18.17+.

> Not affiliated with or endorsed by Google. Antigravity is a Google product; this is an independent diagnostic CLI.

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

## Install

Run from a pinned commit (recommended - `github:` refs otherwise follow the default branch):

```bash
npx github:devloper961-maker/antigravity-mcp-doctor#v0.2.0 find
```

Or track the latest commit:

```bash
npx github:devloper961-maker/antigravity-mcp-doctor find
```

Or clone and run `node bin/cli.js <command>`.

Not published to npm.

### Antigravity plugin

The repo is also a valid Antigravity plugin (`plugin.json` + `/mcp-doctor` skill) that bundles this CLI, so it works without npm:

```bash
agy plugin install https://github.com/devloper961-maker/antigravity-mcp-doctor
```

Then ask Antigravity to diagnose MCP, or run `/mcp-doctor`. The skill runs the bundled CLI from the installed plugin directory. Validate the bundle with:

```bash
agy plugin validate .
```

## Commands

| Command | Runs servers? | What it does |
|---|---|---|
| `find` | no | Lists every known config location and whether it exists |
| `check` | no | Validates JSON + schema: one transport per server, field types, duplicate entries, hidden eager tools, placeholder vars, relative `cwd`, credentials in URLs, literal secrets |
| `probe` | **yes** | Starts each server exactly as Antigravity would (command, args, env, cwd) and runs a real MCP `initialize` + `tools/list` handshake with a timeout; reports tool count, approximate schema tokens and latency |
| `convert <file>` | no | Rewrites Cursor / Claude Desktop / VS Code MCP configs into Antigravity's `mcpServers` shape |
| `doctor` | no | Checks `node`, `npx`, `uvx`, `python`, `pipx` on PATH and config presence |
| `all` | no | `find` + `doctor` + `check` (default) |

Flags: `--config <path>`, `--server <name>`, `--timeout <seconds>`, `--write <path>`, `--merge`, `--force`, `--show-secrets`, `--json`.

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

`convert` masks secrets by default, and refuses to replace an existing file:

```bash
# print the converted config (values masked)
antigravity-mcp-doctor convert cursor-mcp.json

# add new servers, keep the ones already in the Antigravity config
antigravity-mcp-doctor convert cursor-mcp.json --write ~/.gemini/config/mcp_config.json --merge

# replace the file deliberately
antigravity-mcp-doctor convert cursor-mcp.json --write ./mcp_config.json --force
```

## Config locations

| Scope | Path | Source |
|---|---|---|
| global | `~/.gemini/config/mcp_config.json` | official docs |
| workspace | `<project>/.agents/mcp_config.json` | official docs |
| global | `~/.gemini/antigravity/mcp_config.json` | app-data path used by vendor install guides |
| global | `%APPDATA%\Antigravity\mcp.json` (Windows), `~/Library/Application Support/Antigravity/mcp.json` (macOS), `~/.config/antigravity/mcp.json` (Linux) | third-party guide; at least one report says the path is wrong - treat as legacy |

The Antigravity UI is authoritative: **Customizations -> MCP Servers -> Copy Config File Path** (or **View raw config**). If your file is elsewhere, pass `--config`.

## Security

- **`probe` executes commands.** It runs the `command`/`args`/`env` from your own config, exactly as Antigravity would. Only probe servers you trust. `find`, `check`, `doctor` and `convert` never start a server.
- **No shell interpolation.** `shell: true` is never used. On Windows, `.cmd`/`.bat` shims (for example `npx.cmd`) are launched through `cmd.exe /d /s /c` with every token quoted by the tool; an argument such as `x&echo pwned>file` reaches the server literally and is not executed (covered by a test). Arguments containing `"`, CR or LF cannot be represented safely and are refused.
- **Secrets are masked in output.** `convert` prints `env`/`header` values and URL credentials as `<redacted>` unless you pass `--show-secrets`. Values copied into the file by `--write` are kept as-is, so treat that file as a secret and keep it private.
- **No surprise overwrites.** `--write` refuses to replace an existing file unless `--merge` or `--force` is given. On POSIX the file is created with mode `0600`.
- **Bounded input and output.** Config files over 2 MiB are refused. A server that writes more than 1 MiB to stdout, hangs, or exits early is stopped and reported; on POSIX the whole process group is killed so `npx` wrappers do not leave orphans.
- **No runtime dependencies.** Nothing is installed at run time; the published tree is `bin/` + `src/` only. `npx github:` executes the default branch, so pin a tag/commit (`#v0.2.0`) if you want reproducibility.

See [SECURITY.md](SECURITY.md) for the threat model and how to report a problem.

## Limitations

- It diagnoses; it does not patch the Antigravity IDE or its backend. Quota/429 errors, IDE crashes and update breakage are Google-side and out of scope.
- Remote probing reports `AUTH` for OAuth-protected servers instead of performing the browser login for you.
- Tool token estimates are `JSON length / 4`, a rough proxy, not a tokenizer.
- When an argument is passed through a Windows `.cmd`/`.bat` shim, `%VAR%` is expanded by `cmd.exe` - the same thing cmd does for Antigravity. `check` warns about `%VAR%` in `env` values, where Antigravity does not expand it.
- Merged view when both global and workspace files exist assumes workspace-over-global precedence for duplicate names; the actual precedence is Antigravity's.
- Antigravity's `agy mcp` CLI already manages servers from the terminal; this tool focuses on validation, live probing and migration from other editors.

## Development

```bash
node --test     # 33 tests: schema, conversion, masking, shim spawning, probing (stdio + HTTP/SSE), config discovery
```

MIT licensed.
