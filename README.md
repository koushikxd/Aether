# Aether

<img src="docs/app-icon.png" alt="Aether" width="128" height="128">

An agent-first, local markdown alternative to Notion, for macOS, Windows, Linux, and Android.

![Aether with a page open](docs/screenshot.png)

Your pages are plain `.md` files in a folder you pick. There is no account and no server. You can edit them in Aether, in another editor, or through an AI agent with the `aether` CLI. When a file changes on disk, Aether reloads the page.

## Download

Get the latest build from [aether-notes-site.vercel.app](https://aether-notes-site.vercel.app/), which picks your platform, or from [Releases](https://github.com/koushikxd/Aether/releases/latest).

- macOS: paste this in Terminal. It installs the right build for Apple Silicon or Intel into Applications and opens it.

  ```bash
  curl -fsSL https://aether-notes-site.vercel.app/install.sh | bash
  ```

  Aether is not notarized yet, so macOS refuses to open a `.dmg` downloaded in a browser. If you already did that, go to System Settings, Privacy & Security, and click Open Anyway.

- Windows: the `-setup.exe` installer. It downloads WebView2 if your system lacks it.
- Linux: the `.AppImage`, `.deb`, or `.rpm`.
- Android: the `_android_arm64.apk` from the newest `android-v` release on [Releases](https://github.com/koushikxd/Aether/releases). The app clones your workspace from a git repository over HTTPS with an access token, and syncs it. See [the Android section of the spec](docs/project-spec.md#android).

## What it does

- The editor shows formatted text and saves plain markdown that other apps can open. `Cmd+Shift+M` shows the source.
- Pages nest. A page's sub-pages live in a folder next to it, and the sidebar shows them as a tree. Moving or renaming a page rewrites the links that point to it.
- Type `/` for blocks: callouts, toggles, tables, task lists, Mermaid diagrams, KaTeX math, images, and `[[wikilinks]]`.
- Import a Notion export, and Aether rebuilds it as pages, sub-pages, and assets. See [Moving from Notion](#moving-from-notion).
- Pages open in tabs, and each tab has its own back and forward history.
- Git sync is optional. Private pages are encrypted before git sees them, so they can sync through a shared remote.
- The command menu can edit the open page with Claude Code, Codex, OpenCode, or Ollama. Ollama runs fully offline.
- The app is 5 to 10 times smaller than Obsidian or Notion.

## Moving from Notion

1. In Notion, open a page's ••• menu and pick Export. Choose HTML as the format, and turn on Include subpages and Create folders for subpages.
2. In Aether, open Settings, Workspace, Export and Import, then Import from Notion, and pick every zip Notion gave you. A large export comes in several parts.

What comes across:

- Pages and sub-pages, keeping their nesting, with links between them pointing at the imported pages.
- Headings, lists, to-dos, quotes, code, callouts, toggles, equations, simple tables, dividers, images, files, bookmarks, text colors, and highlights.
- Page properties, as YAML frontmatter at the top of the page.

What does not:

- Databases. Aether has no databases, so each one becomes a page with a plain markdown table of its rows, and each row becomes a sub-page. Views (board, calendar, gallery, timeline), filters, sorts, and editing as a database are lost.
- Columns. Their blocks are stacked down the page.
- Any other block Aether has no form for. Its text is kept as a plain paragraph, and the import summary lists it.
- Links to pages that were not in the export. The link text stays, without the link.

See [docs/notion-import.md](docs/notion-import.md) for the full mapping.

## For agents

In Settings, Integrations, Install CLI tool puts `aether` on your PATH, and Install agent skill teaches Claude Code, Codex, and other agents how to use it.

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

You need Node.js (the current LTS), Bun at the version in `package.json` (`packageManager`; install it with `npm i -g bun@<version>`, since `bun lint` ships only in canary builds), Rust 1.70+, and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
git clone https://github.com/koushikxd/Aether.git
cd Aether
bun install
bun tauri dev
```

`bun tauri build` makes a release build. [docs/project-spec.md](docs/project-spec.md) describes every feature, and [docs/architecture.md](docs/architecture.md) explains how the code fits together.

Built with [Tauri](https://tauri.app/), [React](https://react.dev/), [TipTap](https://tiptap.dev/), [Tailwind CSS](https://tailwindcss.com/), and [Tantivy](https://github.com/quickwit-oss/tantivy).

Cloned from [erictli/scratch](https://github.com/erictli/scratch).

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Sponsor

Aether is free and open source. If it saves you time, you can support its development on [GitHub Sponsors](https://github.com/sponsors/koushikxd).

## License

[MIT](LICENSE)
