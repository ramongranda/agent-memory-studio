# Agent Memory Studio — Development Plan

**Revision 1 · 31 December 2026 · Implementation plan**

[Live activity & diagnostics](LIVE.md) · [Desktop builds](DESKTOP.md) · [Mobile readers](MOBILE.md) · [Design spec](design/DESIGN.md) · [Source contracts](contracts/sources-v1.md)

## Goal and boundaries

Agent Memory Studio is the local-first observability, diagnostics, and paired mobile review surface (web, Windows, Linux, macOS, Android, iOS) for the five-project **Agent** ecosystem. Studio stays **read-only with respect to agent credentials and inference**: it never reads API keys or proxies LLM traffic directly, and only invokes bounded, user-initiated local CLIs (`amk`, `amr`) or reads sanitized local JSON reports.

## Roadmap

| Phase | Scope | Status | Exit criteria |
| --- | --- | --- | --- |
| **S1 · Core Dashboard, Desktop & Mobile** | Embedded single-file React/TS web app served by Axum, Tao/Wry desktop wrapper with verified updates, Android & iOS readers with TLS cert pinning, QR pairing, single-use reviews, and 4-client hook diagnostics. | **Done** | Playwright + axe WCAG AA, desktop smoke tests, and Android/iOS simulator checks green in CI. |
| **S2 · Agent Model Router Observability** | Sanitized `agent.router.v1` ingestion (`~/.agent-memory-studio/router.json`), **Agent Model Router** card and 16-task evaluation table in **Agentes**, mobile summary row in `paired_report()`, and grouped alerts on provider errors/failovers. | **Done** | Rust unit tests and web build green; secrets/extra fields stripped by `live.rs`. |
| **S3 · On-Demand Model Re-evaluation Control** | Add a **"Reevaluar modelos"** button in **Agentes** (`POST /api/v1/router/reevaluate`, guarded by `x-amk-dashboard: 1` and bounded timeout) with a zero-config priority selector (**`Ahorro`** · **`Equilibrado`** · **`Calidad`** · **`Grado militar`** (`military`)) invoking `amr evaluate --mode <mode> --publish` locally (plus optional benchmark support). | **Done** | Clicking the button refreshes discovered providers, 16-task winners, active mode label, and token savings without exposing secrets; fast mode uses 0 tokens and `military` selects maximum frontier quality. |
| **S4 · SkyVektor Autonomous Control & Remote Kill-Switch** | Surface live SkyVektor `autonomous_scoped` session status in **Agentes** and mobile readers, and expose high-risk single-use approval (`review`) plus an independent emergency stop (`stop`) trigger from paired Android/iOS devices. | **Planned** | Remote stop closes SkyVektor broker admission in `<200 ms` on LAN; high-risk boundaries cannot proceed without explicit operator decision. |
| **S5 · Hardening & Maintainability** | Split `Semaphore::new(2)` by route class to eliminate `429` starvation; support AMK `--share` (`Global/` notes) in `graph.rs`; enforce private-IP validation on file-based mobile pairing (`Pairing.kt` / `Pairing.swift`); persist Skill favorites on desktop; decompose `apps/web/src/main.tsx` and `style.css`; add `clippy`/tests for `apps/desktop`. | **Planned** | Zero `429` false-offline states under concurrent polling, `graph.rs` handles `--share`, and desktop/mobile security tests pass in CI. |
