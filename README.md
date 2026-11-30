# Aether

<img src="docs/app-icon.png" alt="Aether" width="128" height="128">

An agent-first, local markdown alternative to Notion, for macOS, Windows, Linux, and Android.

![Aether with a page open](docs/screenshot.png)

Your pages are plain `.md` files in a folder you pick. There is no account and no server. You can edit them in Aether, in another editor, or through an AI agent with the `aether` CLI. When a file changes on disk, Aether reloads the page.

## Download

Get the latest build from [aether-notes-site.vercel.app](https://aether-notes-site.vercel.app/), which picks your platform, or from [Releases](https://github.com/koushikxd/Aether/releases/latest).

- macOS: the `.dmg` for Apple Silicon (`aarch64`) or Intel (`x64`). Aether is not notarized yet, so the first time you open it, go to System Settings, Privacy & Security, and click Open Anyway.
- Windows: the `-setup.exe` installer. It downloads WebView2 if your system lacks it.
- Linux: the `.AppImage`, `.deb`, or `.rpm`.
- Android: the `_android_arm64.apk` from Releases. The app clones your workspace from a git repository over HTTPS with an access token, and syncs it. See [the Android section of the spec](docs/project-spec.md#android).

## What it does

- The editor shows formatted text and saves plain markdown that other apps can open. `Cmd+Shift+M` shows the source.
- Pages nest. A page's sub-pages live in a folder next to it, and the sidebar shows them as a tree. Moving or renaming a page rewrites the links that point to it.
- Type `/` for blocks: callouts, toggles, tables, task lists, Mermaid diagrams, KaTeX math, images, and `[[wikilinks]]`.
- Import a Notion HTML export, and Aether rebuilds it as pages, sub-pages, and assets.
- Pages open in tabs, and each tab has its own back and forward history.
- Git sync is optional. Private pages are encrypted before git sees them, so they can sync through a shared remote.
- The command menu can edit the open page with Claude Code, Codex, OpenCode, or Ollama. Ollama runs fully offline.
- The app is 5 to 10 times smaller than Obsidian or Notion.

## For agents

In Settings, Integrations, Install CLI Tool puts `aether` on your PATH, and Install Agent Skill teaches Claude Code, Codex, and other agents how to use it.

```bash
aether search "launch"
aether read "Launch plan"
echo "- [ ] Record the demo" | aether append "Launch plan"
aether sync
```

The CLI works with the app closed. It cannot see private pages, and it hands commit and sync to the running app, which holds the encryption key. See [docs/cli.md](docs/cli.md).

## Shortcuts

| Shortcut          | Action                 |
| ----------------- | ---------------------- |
| `Cmd+K`           | Command menu           |
| `Cmd+N`           | New page               |
| `Cmd+Shift+N`     | New sub-page           |
| `Cmd+Shift+F`     | Search pages           |
| `Cmd+T`           | Open a page in a tab   |
| `Cmd+Shift+M`     | Toggle markdown source |
| `Cmd+Shift+Enter` | Focus mode             |
| `Cmd+/`           | All shortcuts          |

Use `Ctrl` instead of `Cmd` on Windows and Linux.

## Build from source

You need Node.js 18+, pnpm, Rust 1.70+, and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
git clone https://github.com/koushikxd/Aether.git
cd Aether
pnpm install
pnpm tauri dev
```

`pnpm tauri build` makes a release build. [docs/project-spec.md](docs/project-spec.md) describes every feature, and [docs/architecture.md](docs/architecture.md) explains how the code fits together.

Built with [Tauri](https://tauri.app/), [React](https://react.dev/), [TipTap](https://tiptap.dev/), [Tailwind CSS](https://tailwindcss.com/), and [Tantivy](https://github.com/quickwit-oss/tantivy).

Cloned from [erictli/scratch](https://github.com/erictli/scratch).
