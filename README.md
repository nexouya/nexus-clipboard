<div align="center">

# Nexus Clipboard

Search your clipboard history, preview a result and paste it back into the app you were using.

[**Releases**](https://github.com/nexouya/nexus-clipboard/releases/latest) · [**Windows build & validation**](docs/windows-validation.md) · [**فارسی**](README.fa.md)

</div>

![Nexus Clipboard history, search and preview with sample data](image/Nexus_en.png)

## First run on Windows

1. Open [Releases](https://github.com/nexouya/nexus-clipboard/releases) and choose the x64 setup executable from the version you want. A published release may predate this branch. The NSIS installer requests administrator access; the desktop app needs [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Open Nexus and copy a short piece of text in another app. Press **Ctrl+Shift+V**, search for it and select the entry. By default, Nexus pastes into the previous window.
3. Open **Settings** with **Ctrl+,**. Choose a palette, adjust retention or exclude apps whose content you do not want to capture.

A checksum verifies a download against the supplied hash. It is **not** a publisher signature. See [Windows validation](docs/windows-validation.md) for build commands and how to inspect a candidate.

## What you can do

- **Find an earlier copy.** Search text with SQLite FTS5, filter by kind, or pin entries. Preview text, code, links, images and file paths before pasting.
- **Work with text offline.** Format JSON, change identifier case, encode URLs or remove duplicate lines. These transforms run locally.
- **Set the look.** Choose Mint, Iris, Steel, Rose, Copper or Graphite. Use light mode, dark mode or follow the system.
- **Control capture.** Pause the watcher, exclude applications or adjust how long to keep entries. On Windows the watcher receives clipboard change notifications instead of repeatedly polling.

## Keyboard shortcuts

| Where | Keys | Action |
| --- | --- | --- |
| Global | `Ctrl+Shift+V` | Open the quick picker |
| Global | `Ctrl+Shift+B` | Paste the previous entry |
| Global | `Ctrl+Shift+P` | Open the command palette |
| Main window | `Ctrl+F` or `/` | Focus search |
| History | `↑` / `↓` or `j` / `k` | Move selection |
| History | `Enter` | Use the selected item |
| History | `P` · `Delete` | Toggle pin · move to trash |
| Main window | `Ctrl+K` · `Ctrl+,` | Commands · settings |

These are the defaults. If another app already owns a global shortcut, change it in Settings.

## Privacy and storage

History is stored under `%APPDATA%\dev.nexus.clipboard` on Windows. Ordinary history is **not** an encrypted database. The vault uses XChaCha20-Poly1305 for entries classified as sensitive. Detection is heuristic; pause capture before copying secrets. Treat history exports and backups as private files.

AI transforms are off by default. If you enable a provider, the text you submit and your instruction go to that endpoint. Configure Anthropic, OpenAI or an OpenAI-compatible endpoint (including a local model) in Settings. Avoid sending sensitive content to external providers.

## Development

The renderer uses React, TypeScript and Vite. Tauri 2 hosts it and connects to the Rust capture, storage and paste services. Use Node.js 24, pnpm 10, stable Rust and the [native prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

```sh
pnpm install --frozen-lockfile
pnpm build     # type-check and build the renderer only
pnpm test:frontend
pnpm app:dev   # launch the native app with hot reload
```

The [Windows guide](docs/windows-validation.md) separates packaging, native tests, storage benchmarks and browser previews. The [manual validation workflow](.github/workflows/windows-validation.yml) does not publish releases. For Linux packaging, see [packaging/](packaging/).

[GNU Affero General Public License v3.0 only](LICENSE)
