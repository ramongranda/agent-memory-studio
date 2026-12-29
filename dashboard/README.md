# Agent Memory Kit dashboard

A local, read-only React and TypeScript dashboard served by Rust and Axum. Vite builds one HTML file embedded in the binary. The [design specification](DESIGN.md) covers the Spanish interface, responsive layouts and accessibility checks.

![Portable overview with synthetic client scores and the paired latency chart](preview.png)

## Build and run

Use Node 24 or newer, npm and Rust 1.91.1 or newer. From the dashboard directory run the following.

```sh
npm ci
npm run build
cargo run --locked --release
```

Open the printed loopback address. Stop the process with Ctrl+C. To use a persistent command, run `install -Dm755 target/release/amk-dashboard "$HOME/.local/bin/amk-dashboard"`. The binary reads from the build checkout and its sibling `skyvektor`. Rebuild if you move it. Use `amk-dashboard --offline` to skip all external CLI calls. The embedded web client and server require no Python or Node at runtime. The optional AMK command may use its own Python dependencies.

## Native apps

Choose **Para móvil** to download a snapshot for Android or iOS. See the [mobile guide](MOBILE.md) for import, privacy, compatibility and build instructions.

## Evidence and privacy

- The skills catalog reads the two local skills directories. The latency comparison reads the historical AMK experiment in `eval/reports/paired-latency.json`. Each point is the median of 15 consecutive responses, with a separate table.
- Client scores and findings use the existing `target/skill-audit/report.json` snapshot. Refresh it from AMK via `python3 scripts/skill_audit.py --skyvektor ../skyvektor`. The dashboard reload button reads the latest files. It does not rerun paid model calls.
- The simulated comparison reads `skyvektor/target/matrix-scripted.jsonl`. Generate that optional artifact with the existing SkyVektor matrix tool in its own checkout. Compare equally sized groups from the same experiment.
- The optional local CLI supplies scoped note filenames, aggregate pilot counts and, on request, pattern summaries. Missing inputs produce empty states. No note bodies, UI captures, approval actions or credentials are requested.
- The server binds to 127.0.0.1. Use a trusted local machine. This is not a network authentication service. The portable HTML download opens in a browser with JavaScript enabled, including offline. It includes catalog descriptions and benchmark numbers. It excludes scoped filenames, pilot counts, private patterns and audit findings. Review the file before sharing it. Mobile file viewers may require opening it in a full browser.

## Validation

```sh
npm run build
cargo build --locked
cargo test --locked
cargo clippy --locked -- -D warnings
npx playwright install chromium
npm test
```

The Playwright suite starts the Rust server in offline mode. It checks all eight views at five widths, WCAG A/AA rules with axe on three widths, 200% root text, keyboard navigation, filtering, chart toggles, origin restrictions and portable export. Screenshots are saved locally under `target/screens`. The test profile does not call any hosted model.
