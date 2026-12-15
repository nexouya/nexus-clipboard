# Windows build and validation

A build, a browser preview and a Windows clipboard test answer different questions. Keep their results separate. No number below is a performance claim.

## Build a candidate

Use an x64 Windows desktop with [Tauri's Windows prerequisites](https://v2.tauri.app/start/prerequisites/): Visual Studio C++ Build Tools, the Windows SDK, WebView2 and stable Rust with the MSVC toolchain. Install Node.js 24, pnpm 10 and PowerShell 7. Run these commands from the project root:

```powershell
pnpm install --frozen-lockfile
pnpm exec tauri build --ci --no-sign --bundles nsis -- --locked
```

The Tauri command runs the TypeScript and Vite build, compiles Rust and packages an **unsigned** NSIS installer under `src-tauri/target/release/bundle/nsis/`. The installer is configured for all users and requests elevation. Do not run a new build against a personal clipboard database for QA. Use a disposable Windows VM first.

To check a downloaded installer, use the **exact** path you downloaded:

```powershell
$setup = Read-Host 'Path to the setup executable'
Get-FileHash -Algorithm SHA256 -LiteralPath $setup
Get-AuthenticodeSignature -LiteralPath $setup | Select-Object Status, SignerCertificate
```

Compare the hash with the one supplied for that exact file. Stop on a mismatch. `NotSigned` means Windows has no publisher signature to validate. A matching SHA-256 does not establish who published a file.

## Manual CI, without publishing

Start **Actions → Windows validation → Run workflow** on a trusted revision. This is a [manual, read-only workflow](../.github/workflows/windows-validation.yml), not the release workflow. Its artifacts expire after seven days:

| Artifact | What it contains | What it cannot prove |
| --- | --- | --- |
| `unsigned-windows-x64-candidate` | NSIS package, SHA-256, commit and tool versions | Successful installation or passing runtime tests. The package is collected before smoke testing. |
| `renderer-checks` | Browser results and screenshots with simulated desktop commands | Native WebView2, clipboard access or global shortcuts |
| `windows-measurements` | Completed SQLite and Windows reports, when available | Results missing from the artifact, or performance on another computer |

The Windows job preserves the release executable **before** running Cargo integration tests, which can replace the binary in the target directory. The smoke test uses that preserved executable, not an installed copy. If the runner lacks an unlocked interactive desktop, report the native run as blocked and repeat on a disposable Windows VM. Never reroute the smoke job to a personal machine.

## Verify the native app on a disposable VM

Use a new, unlocked Windows account with WebView2 and no saved Nexus data. Disable shared clipboard integration with the VM host. Use synthetic data only. The smoke test overwrites the VM's clipboard, opens a test text field and leaves a test-only profile. It refuses an existing profile. Revert the VM to a clean snapshot between runs rather than deleting user data.

After building, run **before** any Cargo integration tests:

```powershell
pwsh -NoProfile -STA -File ./scripts/smoke.ps1 -DisposableSession -ExePath "$PWD/src-tauri/target/release/nexus-clipboard.exe" -ReportPath "$PWD/smoke.json" -IdleSeconds 30 -Samples 30
```

- **Capture:** report median and 95th percentile in milliseconds, from setting synthetic clipboard text until an external observer sees the expected database row. This includes observer overhead.
- **Paste:** separately report the hotkey-to-textbox median and 95th percentile. The received text must equal the previous synthetic entry.
- **Idle CPU and memory:** record the idle interval, logical processor count, native process and WebView2 process-tree values separately. CPU is normalized across logical processors. A rounded 0% is a sample, not a guarantee. A summed working set can double-count shared pages. For a 35 MB target, 35,000,000 bytes is about 33.38 MiB. State which process scope and metric you compared; do not call the whole app under budget based on the Rust process alone.

To measure storage independently, use the same build inputs and a new report path:

```powershell
cargo test --locked --release --manifest-path src-tauri/Cargo.toml --lib --tests
$env:NEXUS_BENCH_ROWS = '300000'
$env:NEXUS_BENCH_REPORT = "$PWD/storage.json"
cargo test --locked --release --manifest-path src-tauri/Cargo.toml --test qa_bench -- --ignored --nocapture
```

This benchmark uses a temporary, synthetic on-disk SQLite history. Record the row count, page size and per-query p50/p95 in **microseconds**. It measures storage calls after warmup, not end-to-end typing or rendering latency.

## Before a public release

1. Install from the exact package on a clean VM and launch from the Start menu. Check the tray, second launch, close/reopen and uninstall. Record the Windows and WebView2 versions and installer hash.
2. Try all six palettes in light and dark mode. Restart once and check persistence. At the minimum window size and 125% or 150% scaling, check that dropdowns, dialogs and focus indicators stay visible.
3. Copy synthetic English and Persian text, code, links, one image and a file path. Check search, selection, preview, pin, trash and restore. Try the picker and previous-item hotkey from an ordinary text editor.
4. Pause capture and verify an excluded test string never appears. Check a synthetic sensitive entry is masked and not searchable in plaintext. Keep AI disabled and do not upload history, exports, screenshots of real content or raw profiles.
5. Record each check as **passed**, **failed** or **not run**. Attach only synthetic reports and previews to the review. A browser video is a renderer demonstration, not evidence of a native Windows run.
