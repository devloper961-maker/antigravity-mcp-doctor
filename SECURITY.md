# Security policy

## What this tool touches

| Command | Runs a server | Reads configs | Writes files |
|---|---|---|---|
| `find` | no | no (stat only) | no |
| `check` | no | yes | no |
| `doctor` | no | no (PATH + stat) | no |
| `convert` | no | yes | only with `--write` |
| `probe` | **yes** | yes | no |

## Threat model

The tool is a local diagnostic CLI. It assumes:

- The user owns the machine and the MCP config it reads.
- A config file may be **untrusted** (cloned from a repository, pasted from a gist). Therefore the tool must never let config values become shell syntax, must bound what a server can write, and must not silently overwrite files.

It does **not** protect against:

- A malicious server binary that you chose to probe. `probe` runs it with your privileges; that is inherent to testing a server.
- A compromised npm/Node installation used to run the tool.
- Someone reading your terminal scrollback while `--show-secrets` is active.

## Defensive measures

- No `child_process` call uses `shell: true`. Windows shims (`.cmd`/`.bat`) are invoked as `cmd.exe /d /s /c "<quoted line>"` with each token quoted; `&`, `|`, `<`, `>` and parentheses inside a token are inert. Tokens containing `"`, CR, LF or NUL are rejected with `INVALID` instead of being passed through.
- Stdout from a probed server is capped at 1 MiB, stderr at 4 KiB, and the server is killed on timeout. On POSIX the process group is killed so wrappers like `npx` do not leave children behind.
- Config files larger than 2 MiB are refused before `JSON.parse`.
- Converted output masks `env`, `headers` and URL userinfo unless `--show-secrets` is passed.
- `--write` refuses to replace an existing file without `--merge` or `--force`, and creates the file with mode `0600` where the OS supports it.
- `convert` reports unsupported keys instead of dropping them silently.
- Reply ids are checked against request ids; a mismatched JSON-RPC reply is treated as a failure.
- The package has no runtime dependencies and no install scripts (`preinstall`/`postinstall`/`prepare`).

## Reporting a vulnerability

Open a private security advisory at
<https://github.com/devloper961-maker/antigravity-mcp-doctor/security/advisories/new>
or email the address on the GitHub profile. Please include a reproducer (config + command) and the version/commit.

Expect an acknowledgement within a few days. Please do not file a public issue for a working exploit.
