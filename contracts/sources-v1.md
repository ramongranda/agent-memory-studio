# Studio source adapters v1

This version describes what Studio reads. The upstream projects release independently. All paths below are relative to the configured repository root. Missing sources produce empty views.

| Producer | Local input | Fields used |
| --- | --- | --- |
| [AMK](https://github.com/ramongranda/agent-memory-kit) and [SkyVektor](https://github.com/ramongranda/skyvektor) | `skills/*/SKILL.md` | Directory name and single-line description |
| AMK | `target/skill-audit/report.json` | Client status, passed and total counts, local findings |
| AMK | `eval/reports/paired-latency.json` | `paired_latency_ms[]` with baseline and current total times |
| AMK | `eval/reports/heldout-{100,1000,10000}.json` | Mobile p50_ms and p95_ms |
| SkyVektor | `target/matrix-scripted.jsonl` | Scripted arms A, B and C with correct, duration_ns and checks |
| [Agent Model Router](https://github.com/ramongranda/agent-model-router) | `~/.agent-memory-studio/router.json` (`STUDIO_ROUTER_REPORT`) | `agent.router.v1`: `checks`, `providers`, `lanes`, 16-task `tasks` map, `amk_memory_connected` and `stats` |

The optional AMK command receives `--repo` and the configured AMK path. The web panel requests inventory and pilot status, plus patterns on demand. Offline mode and file exports skip these calls.

The [live guide](../LIVE.md) documents the v1 source summaries, optional paired task activity and direct skill comparison.

The server embeds its web client. The independently released mobile readers consume [amk.mobile.v1](mobile-v1/example.json) via a user-selected file. Follow the [compatibility rules](../MOBILE.md#compatibility) before changing that format. Introduce a new adapter version and test both checkouts when an upstream input changes incompatibly.
