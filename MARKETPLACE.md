# Antigravity Marketplace submission

Official channel: the **Antigravity Marketplace partner intake form**
<https://forms.gle/2EX5RFYPoJe1UgxR9> (linked from
<https://antigravity.google/docs/build-plugins#publish-to-the-antigravity-marketplace>).
There is no public Google GitHub repository that accepts third-party tool PRs.

## Bundle

| Item | Value |
|---|---|
| Plugin name | `mcp-config-doctor` |
| Display name | `MCP Config Doctor` |
| Version | `0.2.0` |
| Repository | https://github.com/devloper961-maker/antigravity-mcp-doctor |
| Homepage | https://github.com/devloper961-maker/antigravity-mcp-doctor |
| License | MIT |
| Author | `devloper961-maker` (https://github.com/devloper961-maker) |
| Logo | `assets/logo.svg` (256x256, 9.4% padding) |
| Skill | `skills/mcp-doctor/SKILL.md` (`/mcp-doctor`) |
| Install (GitHub) | `agy plugin install https://github.com/devloper961-maker/antigravity-mcp-doctor` |
| Install (Marketplace, once live) | `agy plugin install mcp-config-doctor@antigravity-plugins-partners` |

Description (manifest): "Diagnose Antigravity MCP setups: find config files,
validate the schema, live-probe servers, and migrate Cursor, Claude and VS Code
configs."

Suggested prompts:

1. Diagnose my MCP servers and tell me which one is failing
2. Check my mcp_config.json for schema and transport problems
3. Convert my Cursor MCP config to Antigravity format

## Local verification (2026-12-07)

```
$ agy --version
1.1.10

$ agy plugin validate .
  [ok]    .
          ✔ skills      : 1 processed
          - agents      : skipped (not found)
          - commands    : skipped (not found)
          - mcpServers  : skipped (not found)
          - hooks       : skipped (not found)

$ agy plugin install .
  [ok]    mcp-config-doctor
          ✔ skills      : 1 processed

$ agy plugin list --json
{ "imports": [ { "name": "mcp-config-doctor", "source": "antigravity",
  "components": ["skills"] } ] }
```

The installed copy was executed from `~/.gemini/config/plugins/mcp-config-doctor`
with the repo out of `cwd`, and `check --json` exited 0 - the bundle is
self-contained.

## Pre-publish checklist

- [x] `plugin.json` has `name`, `displayName`, `description`, `version`, `logo`,
      `suggestedPrompts`, `author`
- [x] `name` is lowercase kebab-case and does not lead with Antigravity/Gemini/Claude/Cursor
- [x] skill frontmatter `name` (`mcp-doctor`) matches its directory
- [x] square bundled logo, legible on light and dark themes
- [x] `README.md` at plugin root documents prerequisites and usage
- [x] validation exits 0 with no Antigravity-file warnings
- [x] local install + run verified
- [ ] submit the partner intake form (needs publisher identity/contact email)
- [ ] Marketplace review

## Notes for the form

- Category suggestion: developer tools / diagnostics (the form's own taxonomy wins).
- The plugin has no MCP servers, OAuth, credentials, or network calls of its own;
  it only reads local config files and, when the user runs `probe`, starts the
  servers the user already configured.
- It is an independent project, not affiliated with Google.
