<p align="center">
  <img src="./assets/prod/logo.svg" width="80" height="80" alt="Gantry logo" />
</p>

<h1 align="center">Gantry</h1>

<p align="center">An unofficial personal fork based on the MIT-licensed <a href="https://github.com/pingdotgg/t3code">T3 Code</a> source code.</p>

> [!IMPORTANT]
> **Unofficial Fork Notice:** Gantry is an independent, unofficial personal fork derived from the MIT-licensed [T3 Code](https://github.com/pingdotgg/t3code) source code. It is **not** affiliated with, endorsed by, sponsored by, or maintained by T3 Tools, Inc. All T3 Code trademarks, wordmarks, logos, icons, and domains belong to T3 Tools, Inc.; see [TRADEMARK.md](./TRADEMARK.md).

Gantry is a desktop, web, and mobile control plane for running coding agents on your machine (Claude Code, Codex, Cursor, OpenCode, Antigravity, Pi, Oh My Pi, Kiro, and ACP agents).

## What Gantry adds on top of upstream

- **Oh My Pi (OMP) provider:** Native support for OMP, including web search/browser/tool activity rendering, to-do lists, subagents, goals, and auto mode.
- **Opt-in telemetry & relay tracing:** Usage analytics and OTLP/relay tracing are disabled by default unless `T3CODE_TELEMETRY_ENABLED=true` is explicitly set, and other tools' auth files are never inspected while off.
- **New-chat usage & quota visibility:** Dithered dot-matrix provider limits and activity overview on new chats, including Antigravity quota refusals and activity.
- **UI & workflow polish:** Live PR state colors on tabs, multi-PR details in thread cards, folded per-turn MCP sign-in notices, post-update version confirmation toast, and self-signed macOS desktop releases via GitHub Actions.

## Building & running locally

See [docs/operations/00_development.md](./docs/operations/00_development.md) for local development setup (`vp i`, `vp run dev`), and [docs/README.md](./docs/README.md) for architecture and internals documentation.

Pre-built personal macOS desktop releases are published under [Releases](https://github.com/koechian/gantry/releases) from the `local-build` branch.

## Attribution & License

- **Upstream project:** [pingdotgg/t3code](https://github.com/pingdotgg/t3code)
- **Source license:** [MIT License](./LICENSE)
- **Trademark policy:** [TRADEMARK.md](./TRADEMARK.md)
