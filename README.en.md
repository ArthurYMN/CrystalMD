<p align="center">
  <img src="./src/renderer/public/logo.svg" alt="CrystalMD Logo" width="76" height="76" />
</p>

<h1 align="center">CrystalMD</h1>

<p align="center">
  <strong>Local-first, cross-platform Markdown editor with a built-in MCP co-pilot for AI agents</strong>
</p>

<p align="center">
  <a href="https://crystalmd.arthurymn.com/"><strong>Website</strong></a> · <a href="./README.md">简体中文</a> · <a href="./README.en.md"><strong>English</strong></a> · <a href="https://github.com/ArthurYMN/CrystalMD/releases/latest">Download Latest</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-10b981.svg" alt="MIT License" />
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-3b82f6.svg" alt="Platforms" />
  <img src="https://img.shields.io/badge/MCP-Streamable%20HTTP-6366f1.svg" alt="MCP Ready" />
  <img src="https://img.shields.io/badge/i18n-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%2F%20English-18181b.svg" alt="Bilingual" />
</p>

---

<p align="center">
  <img src="./docs/images/hero-mcp-copilot.png" alt="CrystalMD workspace showing emerald MCP edit highlight and floating Accept/Undo bubble" width="100%" />
</p>

> **A local-first, open-source cross-platform Markdown desktop editor**, released under the **MIT License**. Your notes always live on your own drive as standard `.md` files with portable `./assets/` folders—zero cloud lock-in.

---

## Key Features

### 1. Live MCP × Agent Co-pilot (Highlight & Accept/Undo)
CrystalMD ships with a lightweight **Streamable HTTP MCP Server** (off by default, one-click toggle in Settings) built specifically for **human-in-the-loop editing**—select text in CrystalMD and ask **Codex** or **Antigravity** to refine it in place:
- **5 focused live-editor primitives**: `get_editor_context`, `replace_selection`, `insert_at_cursor`, `open_and_focus`, and `editor_control`—no redundant wrappers around filesystem operations agents already do better.
- **Non-destructive highlights across both engines**: WYSIWYG (Tiptap) and Split (CodeMirror 6) highlight agent edits via transient decorations without polluting Markdown or undo history.
- **Floating Review Bubble**: Displays edit summary and `±chars` delta with one-click **Accept** (clear highlight, keep edit) or **Undo** (restore original text & selection).
- **Snapshot Guard**: `expectedSelection` prevents accidental overwrites if you move the selection while an agent is thinking.

<p align="center">
  <img src="./docs/images/feature-settings-mcp.png" alt="CrystalMD Settings Center - MCP & Agent one-click setup" width="100%" />
</p>

### 2. Three Editing Modes & Visual GFM Tables
- **WYSIWYG** (Tiptap): Clean, distraction-free rich editing.
- **Split Live Source** (CodeMirror 6): Inline syntax markers, crisp line numbers, live image & GFM table previews, plus a dual-mode **Format Painter** (single-click once, double-click sticky, `Esc` to exit).
- **Read-only Preview**: Clean reading surface (MCP allows reading selections but blocks edits in Preview mode).
- **Visual Table Editing**: 8×8 grid picker, sticky context bar, edge `+` row/column buttons, right-click menu, `Tab` / `Shift+Tab` cell navigation, and column alignment formatting.

<p align="center">
  <img src="./docs/images/feature-split-tables.png" alt="CrystalMD dark mode Split Live Source editor with visual GFM table controls" width="100%" />
</p>

### 3. Unified Settings, Bilingual UI & Offline Help Manual
- **Instant `简体中文 / English` Switching**: Changes apply immediately to native menus, title bar, welcome screen, settings, help manual, and update dialogs without restarting.
- **Centralized Settings (`Cmd/Ctrl + ,`)**: Theme (System / Light / Dark), default mode, auto-save, zoom, MCP switch/port/token with copy-ready snippets, custom update server URL, and Ed25519 public key.
- **Built-in Offline Help Manual**: Press `⇧⌘/` (macOS), `F1` (Windows/Linux), or click the book icon to search guides, MCP troubleshooting, security guardrails, and shortcut sheets offline.

<p align="center">
  <img src="./docs/images/feature-help-i18n.png" alt="CrystalMD built-in offline Help Manual and bilingual interface" width="100%" />
</p>

### 4. Local-First Knowledge Base & Export
- **Folder Workspaces**: Nested directory tree, live filesystem watcher, drag-and-drop moves, inline rename, and OS Trash deletion.
- **Fast Navigation**: `Cmd/Ctrl + P` Quick Open (`:line`, `@heading`, `?search`) and `Cmd/Ctrl + K` workspace full-text search.
- **Wikilinks & Backlinks**: Type `[[Note Title]]` and inspect forward/backlinks in the Inspector panel.
- **Portable Local Images**: Pasted or dropped images save to `./assets/` with SHA-256 deduplication and relative links.
- **Export HTML / PDF**: Export self-contained styled HTML or A4 PDF documents; smooth zoom from 50% to 250%.

---

## Quick MCP Setup (Codex & Antigravity)

1. Open CrystalMD → **Settings (`Cmd/Ctrl + ,`) → MCP & Agent** → turn **Local MCP Control Interface** ON (default endpoint: `http://127.0.0.1:47821/mcp`).
2. Copy the snippet directly from Settings into your agent config:

**Antigravity** (`~/.gemini/config/mcp_config.json`):
```json
{
  "mcpServers": {
    "crystalmd": {
      "url": "http://127.0.0.1:47821/mcp"
    }
  }
}
```
> Note: Antigravity's native HTTP config does not send custom Authorization headers. Keep Bearer Token auth turned off when connecting Antigravity (loopback binding + Host/Origin guards remain active).

**OpenAI Codex** (`~/.codex/config.toml` or CLI):
```toml
[mcp_servers.crystalmd]
url = "http://127.0.0.1:47821/mcp"
```
```bash
codex mcp add crystalmd --url http://127.0.0.1:47821/mcp
```

**Health Check**:
```bash
curl http://127.0.0.1:47821/health
```

---

## Security & Boundary Guardrails

- **Off by default**: MCP starts disabled and can be stopped anytime in Settings.
- **Loopback only & anti-CSRF**: Binds strictly to `127.0.0.1`, rejecting missing/non-local `Host`, non-local `Origin`, and `Sec-Fetch-Site: cross-site` requests.
- **Workspace boundary enforcement**: `open_and_focus` resolves symlinks via `fs.realpath` and restricts access to Markdown files inside authorized roots.
- **Payload & token protection**: 1 MB max body size; optional Bearer token checked via `crypto.timingSafeEqual`; `/health` never leaks tokens.
- **Sanitized rendering & signed updates**: HTML rendering/export passes through `DOMPurify`; updates require SHA-512 and Ed25519 signature verification.

---

## Development & Packaging

```bash
# Install dependencies
npm install

# Run in development mode
npm run dev

# Typecheck & unit tests
npm run typecheck
npm test

# Build production bundle
npm run build

# Package macOS (.app / .dmg / .zip)
npm run dist:mac

# Package Windows (NSIS) / Linux (AppImage)
npm run dist:win
npm run dist -- --linux
```

## macOS First-Launch Note

Local builds use ad-hoc signing without Apple notarization. If macOS displays "is damaged and can't be opened" after downloading, move `CrystalMD.app` to `/Applications` and remove the quarantine attribute:

```bash
xattr -cr /Applications/CrystalMD.app
```

## License

Released under the [MIT License](./LICENSE) © 2026 Arthur. Issues and Pull Requests are warmly welcomed!
