<a name="top"></a>
<div align="center">
  <img src="src-tauri/icons/128x128.png" alt="" width="72" height="72">
  <h1>Nexus Clipboard</h1>
  <p>Find a line of code, a link or a screenshot you copied earlier. Paste it back into the app you were using.</p>
  <p><a href="#start"><strong>Download for Windows</strong></a> &nbsp;·&nbsp; <a href="https://github.com/nexouya/nexus-clipboard/releases/tag/v1.1.1">Release notes · v1.1.1</a> &nbsp;·&nbsp; <a href="README.fa.md">فارسی</a></p>
  <p><a href="#themes"><kbd>Six themes</kbd></a> &nbsp; <a href="#search"><kbd>Search</kbd></a> &nbsp; <a href="#shortcuts"><kbd>Shortcuts</kbd></a> &nbsp; <a href="#privacy"><kbd>Privacy</kbd></a> &nbsp; <a href="#build"><kbd>Build</kbd></a></p>
  <a href="docs/screenshots/overview.webp"><img src="docs/screenshots/overview.webp" width="100%" alt="Nexus Clipboard showing the history, search field and selected item preview"></a>
  <br>
  <sub>Screenshots show the packaged v1.1.1 interface running in Chromium with sample data and simulated Tauri IPC. They are not captures from the native Windows app.</sub>
</div>

<a name="start"></a>

## Windows x64 · v1.1.1

[**Setup EXE**](https://github.com/nexouya/nexus-clipboard/releases/download/v1.1.1/Nexus.Clipboard_1.1.1_x64-setup.exe) · [**No-install ZIP**](https://github.com/nexouya/nexus-clipboard/releases/download/v1.1.1/Nexus.Clipboard_1.1.1_x64-no-install.zip) · [SHA-256](https://github.com/nexouya/nexus-clipboard/releases/download/v1.1.1/SHA256SUMS-Windows.txt) · [All releases](https://github.com/nexouya/nexus-clipboard/releases)

Both downloads are **unsigned** and require [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/). Setup installs for all users and requests administrator access. For the ZIP, extract the folder before launching. Both use the same history. [Verify the download](docs/windows-validation.md#build-a-candidate) before running it.

1. Open Nexus. In a text editor, copy `release notes`, then copy something else.
2. Press **Ctrl+Shift+V**, type `release` and press **Enter**. The quick picker pastes the earlier text into the editor by default.
3. In the main window, open **History view** beside the sort menu. Choose **List** for a timeline, **Gallery** for large image previews or **Grid** for three cards across. The grid adapts to the space available. Nexus remembers your choice.

<details>
<summary><strong>See the quick picker and appearance settings</strong></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/quick-picker.webp"><img src="docs/screenshots/quick-picker.webp" width="100%" alt="Quick picker with type filters and a preview"><br><strong>Quick picker</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/appearance.webp"><img src="docs/screenshots/appearance.webp" width="100%" alt="Appearance settings showing six palettes and System, Light and Dark modes"><br><strong>Appearance settings</strong></a></td>
  </tr>
</table>

</details>

<a name="themes"></a>

## Six themes, light and dark

Open **Settings → Appearance** to choose a palette. Pick **Light**, **Dark** or **System** independently. Expand a palette below to compare the same gallery in both modes. Select any screenshot for a closer look.

<details open>
<summary><strong>Mint</strong> &nbsp; <code dir="ltr">#10B981</code> &nbsp; Default</summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/mint-light.webp"><img src="docs/screenshots/mint-light.webp" width="100%" alt="Gallery in Mint with light mode"><br><strong>Light</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/mint-dark.webp"><img src="docs/screenshots/mint-dark.webp" width="100%" alt="Gallery in Mint with dark mode"><br><strong>Dark</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>Iris</strong> &nbsp; <code dir="ltr">#6366F1</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/iris-light.webp"><img src="docs/screenshots/iris-light.webp" width="100%" alt="Gallery in Iris with light mode"><br><strong>Light</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/iris-dark.webp"><img src="docs/screenshots/iris-dark.webp" width="100%" alt="Gallery in Iris with dark mode"><br><strong>Dark</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>Steel</strong> &nbsp; <code dir="ltr">#3B82F6</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/steel-light.webp"><img src="docs/screenshots/steel-light.webp" width="100%" alt="Gallery in Steel with light mode"><br><strong>Light</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/steel-dark.webp"><img src="docs/screenshots/steel-dark.webp" width="100%" alt="Gallery in Steel with dark mode"><br><strong>Dark</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>Rose</strong> &nbsp; <code dir="ltr">#F43F5E</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/rose-light.webp"><img src="docs/screenshots/rose-light.webp" width="100%" alt="Gallery in Rose with light mode"><br><strong>Light</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/rose-dark.webp"><img src="docs/screenshots/rose-dark.webp" width="100%" alt="Gallery in Rose with dark mode"><br><strong>Dark</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>Copper</strong> &nbsp; <code dir="ltr">#F59E0B</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/copper-light.webp"><img src="docs/screenshots/copper-light.webp" width="100%" alt="Gallery in Copper with light mode"><br><strong>Light</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/copper-dark.webp"><img src="docs/screenshots/copper-dark.webp" width="100%" alt="Gallery in Copper with dark mode"><br><strong>Dark</strong></a></td>
  </tr>
</table>

</details>

<details>
<summary><strong>Graphite</strong> &nbsp; <code dir="ltr">#94A3B8</code></summary>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/graphite-light.webp"><img src="docs/screenshots/graphite-light.webp" width="100%" alt="Gallery in Graphite with light mode"><br><strong>Light</strong></a></td>
    <td width="50%" align="center"><a href="docs/screenshots/graphite-dark.webp"><img src="docs/screenshots/graphite-dark.webp" width="100%" alt="Gallery in Graphite with dark mode"><br><strong>Dark</strong></a></td>
  </tr>
</table>

</details>

<a name="search"></a>

## Search your history

| Try this | What it finds |
| :--- | :--- |
| `"release notes" -draft` | The phrase “release notes” without the word “draft”. |
| `C++` or `✨` | Literal punctuation and emoji, even when a word search would miss them. |
| `کیبورد` | Persian and Arabic keyboard variants, including `كيبورد`. |

Narrow results by type, tag or collection. Results highlight matching text in context. Pin a result, organise several clips together or use a local text tool to format JSON, change case or remove duplicate lines.

<a name="shortcuts"></a>

## Keyboard shortcuts

**By default, Enter copies in History and pastes in the quick picker.** To change a global shortcut, open **Settings → Shortcuts**.

| Where | Keys | Action |
| :--- | :--- | :--- |
| Global | `Ctrl+Shift+V` | Toggle the quick picker |
| Global | `Ctrl+Shift+B` | Paste the previous entry unless it is protected |
| Global | `Ctrl+Shift+P` | Open the command palette |
| Quick picker | `Tab` · `Shift+Tab` | Cycle through content filters |
| Quick picker | `Shift+Enter` | Copy text without formatting instead of pasting |
| Main window | `Ctrl+F` or `/` | Focus search |
| Main window | `Ctrl+K` · `Ctrl+,` | Open commands · open settings |
| History | `↑` `↓` · `←` `→` | Move between rows · move between cards in Gallery or Grid |
| History | `J` · `K` | Select the next or previous entry |
| History | `P` · `Delete` | Toggle pin · move to Trash |

<a name="privacy"></a>

## Privacy and storage

- **Capture:** Pause recording before copying secrets. Automatic detection can miss them. You can exclude apps in **Privacy & security** and set retention in **History & storage**.
- **Local history:** On Windows, Nexus stores data in `%APPDATA%\dev.nexus.clipboard`. Ordinary history is **not encrypted**. Keep backups and exports private.
- **Vault:** By default, Nexus encrypts text it identifies as sensitive with XChaCha20-Poly1305. A locked vault keeps only a masked record of a new secret. Unlock it and copy the original again to save the text.
- **AI tools:** Off by default. If you enable a provider and run an AI transform, Nexus sends your text and instruction to the configured endpoint. Built-in text tools run locally.

<a name="build"></a>

## Build from source

Nexus uses Rust, Tauri 2, SQLite FTS5, React and TypeScript. Install Node.js 24, pnpm 10, stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test:frontend
pnpm app:dev
```

`pnpm build` builds the renderer only. `pnpm app:dev` launches the desktop app.

- **Windows:** [Build an installer and validate it](docs/windows-validation.md) · [Manual validation workflow](.github/workflows/windows-validation.yml)
- **Linux:** [DEB, RPM and AppImage build steps](.github/workflows/release.yml) · [Arch PKGBUILD](packaging/PKGBUILD). The v1.1.1 release has no Linux binaries.
- **Testing:** [Renderer checks, SQLite benchmarks and native smoke tests](scripts/qa/README.md)

---

[AGPL-3.0-only](LICENSE) · [فارسی](README.fa.md) · [Back to top](#top)
