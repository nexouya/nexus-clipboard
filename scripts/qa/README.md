# QA: keep each result within its actual scope

All examples start at the repository root. Use a clean checkout and synthetic data.
The renderer, SQLite and Windows checks measure different things.

## Renderer and state

With Node 24, pnpm 10 and Python 3.12:

```sh
pnpm install --frozen-lockfile
pnpm build
node --test scripts/qa/frontend-logic.test.mjs scripts/qa/history-view.test.mjs scripts/qa/search-highlight.test.mjs scripts/qa/probe.test.mjs
python -m pip install playwright==1.62.0
python -m playwright install chromium
python scripts/qa/verify_ui.py --output qa-output
```

The browser runner serves only the selected build on an ephemeral loopback port,
blocks outbound requests and injects [synthetic IPC](tauri.js) into each clean
browser context. It executes the built React code, not a second UI. It never
launches Tauri. Clipboard actions are **command assertions**, not OS input.
Unexpected IPC, uncaught errors and failed assertions fail the run. No fixture is
imported into the production bundle.

- `ui.json`: result per case, Chromium version, and SHA-256 over sorted relative
  POSIX paths and file contents of the build directory. Use a clean directory or
  stale assets will also affect the digest.
- `screens/`: real renderer screenshots. Includes history, Persian text, picker,
  menus, dialogs, three history layouts, dark/light versions of the six palettes
  and failure captures.
- `views.json`: walks all 7,000 synthetic image records in Grid, samples mounted
  option counts at page boundaries, checks which originals were requested and
  records Gallery's peak thumbnail IPC concurrency. This is **not** a memory or
  native decoding benchmark.
- `perimeter.json`: Chromium RGBA readback of the picker at 780×520 and 560×360
  CSS pixels, each in both schemes at 100%, 125% and 150% device scale. Every
  outer eight-CSS-pixel strip must be opaque, including corners. A near-white
  line along at least 90% of a straight edge fails the test. This cannot check
  WebView2's native frame or desktop composition.
- Use `--dist PATH` for a staged build or `--browser PATH` for a local Chromium
  executable. To retest a specific issue, use e.g. `--only recovery virtual_history`.
- Optional recording requires Playwright's FFmpeg helper
  (`python -m playwright install ffmpeg`) plus `ffmpeg` and `ffprobe` on PATH.
  Append `--video` to record the tour after testing, or `--only video` to capture
  just the tour. The silent H.264 MP4 joins three browser recordings and pads
  the smaller launcher without stretching it. Its decoder check verifies the
  export, not the visual quality; inspect the transitions before sharing.

The synthetic data includes 11 item types. It supports specific interactions
and fault injection; its JavaScript filtering is **not** an FTS implementation.
`--only history_views gallery_images mixed_search launcher_edges` exercises
view persistence, keyboard navigation, multi-selection, image fallback, mixed
Persian/Latin queries, explicit sorting, and invalidation of previous results
during pending and empty searches. The app's actual query compiler and ranking
are tested separately in Rust.

## File-backed SQLite benchmark

Use a machine with the project's [build prerequisites](../../docs/windows-validation.md).
Keep the executable used for any Windows smoke run separate from Cargo test outputs.
The default is 100,000 rows. Set `NEXUS_BENCH_ROWS` to a multiple of 1,000 between
100,000 and 1,000,000. Set `NEXUS_BENCH_REPORT` to a fresh JSON path if desired.

```sh
cargo test --locked --release --manifest-path src-tauri/Cargo.toml --test qa_bench -- --ignored --nocapture
```

[The benchmark](../../src-tauri/tests/qa_bench.rs) seeds a new temporary SQLite
WAL database through the real repository, in 2,000-row transactions. Choose a
disk-backed temp directory if physical storage is relevant. Seeding and
`PRAGMA optimize` are outside the measured calls. The run verifies the 90%-deep
timeline boundary against an independent ordered lookup. It also walks an entire
tied-rank result set, round-tripping each cursor through JSON and checking for
duplicates and omissions.

Each case warms up four times and measures 32 calls to Rust `items::list` with
80-row pages. The first-page timing includes the total count. The next-page
timings reuse an actual cursor or a prepared deep boundary. Values are wall-clock
**microseconds**, nearest-rank p50 and p95, on a warm cache. Search includes
prefix matches at three selectivities, a Persian phrase, an indexed miss and
an emoji-only literal miss. The latter may scan the entire history. These times
do not include keyboard debounce, IPC, rendering, capture or paste.

## Native Windows smoke

Read [the disposable VM instructions](../../docs/windows-validation.md) before
running anything. The test is intentionally opt-in. It **overwrites the test
session's clipboard**, requires a fresh Windows user, refuses an existing Nexus
profile and leaves the synthetic profile in the VM for inspection. It must not be
run on a personal workstation, shared clipboard or persistent CI account.

The native report records the exact executable hash. The CPU sample counts
processes present at both endpoints, normalized over logical processors.
The working-set sum includes shared pages and is not a unique-memory estimate.
The synthetic probe observes the committed row and the focused WinForms field;
latencies include polling and test transport. Passing the Node-only probe test
does not establish any Windows runtime performance. Never upload raw profiles
or logs as test artifacts.

The independent stripe detector can be tested without a desktop:

```sh
pwsh -NoProfile -File scripts/qa/launcher-edges.test.ps1
```

Its six synthetic cases test only the classifier, not Windows rendering.
For an additional native heuristic, append `-CheckLauncherEdges` to the full
`scripts/smoke.ps1 -DisposableSession` invocation **only in a fresh unlocked
disposable Windows VM with clipboard sharing disabled**. This checks the
foreground test picker's PID and title, then samples its own window DC at
the client and visible-frame edges. It records dimensions and stripe widths,
not screenshots or pixel values. Two consecutive near-white lines trigger a
warning and a failing result. Blank or unreadable GDI returns are inconclusive,
not passes. Inspect the actual Windows display as well: this method cannot
guarantee what DWM finally presents on screen.
