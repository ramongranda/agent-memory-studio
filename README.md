# Agent Memory Studio

A local [React](https://github.com/facebook/react) and [TypeScript](https://github.com/microsoft/TypeScript) dashboard served by [Rust](https://github.com/rust-lang/rust) and [Axum](https://github.com/tokio-rs/axum). [Vite](https://github.com/vitejs/vite) builds one HTML file embedded in the binary. The [design specification](design/DESIGN.md) covers the Spanish interface, responsive layouts and accessibility checks.

[Live activity, pairing and single-use reviews](LIVE.md) · [Verified installation and updates](DESKTOP.md#verified-installation-and-optional-updates)

Connect [Codex, GitHub Copilot CLI, Claude Code or OpenCode](LIVE.md#automatic-turns) to see local turns in **Agentes** without wrapping each command.
See [agent diagnostics](LIVE.md#agent-diagnostics) to check detection, configuration, Codex permissions and recent activity.
Use the [notification center](LIVE.md#notification-center) for failed tasks, missing signals and possible memory conflicts.
Set [quiet hours and local notification priority](LIVE.md#delivery-and-history) on desktop or in the [mobile readers](MOBILE.md#local-notifications).
For alerts with the app dismissed, see [Android local monitoring and optional APNs or FCM delivery](MOBILE.md#background-alerts).

## Agent ecosystem

Agent is a family of tools for coding agents. Choose the components that fit your workflow.

| Project | Role |
| --- | --- |
| [Agent Memory Kit](https://github.com/ramongranda/agent-memory-kit) | Share scoped Markdown memory across coding agents and manage local credentials. |
| [SkyVektor](https://github.com/ramongranda/skyvektor) | Test desktop workflows in a simulator and compare scripted runs. |
| [Agent Memory Studio](https://github.com/ramongranda/agent-memory-studio) **(this repository)** | Monitor Agent activity on the web, Windows, Linux and macOS. Pair Android or iOS for live reports and individual reviews. |
| [Agent DevOps Kit](https://github.com/ramongranda/agent-devops-kit) | Connect agents to Jenkins, Jira, Confluence, GitHub Actions and SonarQube through MCP. |
| [Agent Model Router](https://github.com/ramongranda/agent-model-router) | Zero-config Rust local model router with auto-discovery and 16-task evaluation across connected providers. |

Studio reads local reports from AMK and SkyVektor. The optional AMK CLI supplies scoped data to the web panel. The mobile readers support offline files and temporary live sessions. DevOps Kit runs separately.

![Portable overview with synthetic client scores and the paired latency chart](design/preview.png)

[Source contracts](contracts/sources-v1.md) · [Agent skill](skills/studio-guide/SKILL.md) · [Desktop builds](DESKTOP.md) · [Mobile builds](MOBILE.md)

## Desktop apps

[Download Windows, Linux and macOS builds](https://github.com/ramongranda/agent-memory-studio/actions/workflows/desktop.yml) or [build locally](DESKTOP.md). The desktop window uses [Tao](https://github.com/tauri-apps/tao) and [Wry](https://github.com/tauri-apps/wry) to display the same local dashboard.

## Build and run

Use Node 24 or newer, npm and Rust 1.91.1 or newer. From the Studio repository root run the following.

```sh
npm --prefix apps/web ci
npm --prefix apps/web run build
cargo run --locked --release
```

Open the printed loopback address. Stop the process with Ctrl+C. To use a persistent command, run `install -Dm755 target/release/amk-dashboard "$HOME/.local/bin/amk-dashboard"`. Studio reads [Agent Memory Kit](https://github.com/ramongranda/agent-memory-kit) and [SkyVektor](https://github.com/ramongranda/skyvektor) from `~/workspaces/agent-memory-kit` and `~/workspaces/skyvektor`. Set `AMK_REPO` and `SKYVEKTOR_REPO` to override these paths at runtime. Both inputs are optional. Use `amk-dashboard --offline` to skip all external CLI calls. The embedded web client and server require no Python or Node at runtime. The optional AMK command may use its own Python dependencies.

## Mobile apps

Choose **Vincular móvil → Generar QR** in the live panel and **Conectar → Escanear QR** on your phone for a [temporary live connection](LIVE.md#scan-a-qr-code). Choose **Para móvil** to download a snapshot for Android or iOS. See the [mobile guide](MOBILE.md) for import, privacy, compatibility and build instructions.

The native clients use [Jetpack Compose](https://github.com/androidx/androidx) on Android and SwiftUI on iOS. The iOS project is generated with [XcodeGen](https://github.com/yonaskolb/XcodeGen).

## Evidence and privacy

- The skills catalog reads the two local skills directories. The latency comparison reads the historical AMK experiment in `eval/reports/paired-latency.json`. Each point is the median of 15 consecutive responses, with a separate table.
- Client scores and findings use the existing `target/skill-audit/report.json` snapshot. Refresh it using the audit tools in the AMK checkout. The dashboard reload button reads the latest files. It does not rerun paid model calls.
- The simulated comparison reads `skyvektor/target/matrix-scripted.jsonl`. Generate that optional artifact with the existing SkyVektor matrix tool in its own checkout. Compare equally sized groups from the same experiment.
- The optional local CLI supplies scoped note filenames, aggregate pilot counts and, on request, pattern summaries. Missing inputs produce empty states. The optional graph reads local Markdown only under the configured STUDIO_VAULT and sends scoped edges to the dashboard. The dashboard never receives note bodies or credentials.
- The server binds to 127.0.0.1. Use a trusted local machine. This is not a network authentication service. The portable HTML download opens in a browser with JavaScript enabled, including offline. It includes catalog descriptions and benchmark numbers. It excludes scoped filenames, pilot counts, private patterns and audit findings. Review the file before sharing it. Mobile file viewers may require opening it in a full browser.

## Validation

```sh
npm --prefix apps/web run build
cargo build --locked
cargo test --locked
cargo clippy --locked -- -D warnings
(cd apps/web && npx playwright install chromium)
npm --prefix apps/web test
```

The Playwright suite starts the Rust server in offline mode. It checks all eight views at five widths, WCAG A/AA rules with axe on three widths, 200% root text, keyboard navigation, filtering, chart toggles, origin restrictions and portable export. Screenshots are saved locally under `apps/web/target/screens`. The test profile does not call any hosted model.
