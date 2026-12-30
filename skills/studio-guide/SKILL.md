---
name: studio-guide
description: "Build Agent Memory Studio, trace missing AMK or SkyVektor data, or validate an offline mobile snapshot."
---

# Agent Memory Studio

Work from the Studio repository root. Read README.md and contracts/sources-v1.md first.

1. For a build, run `npm --prefix apps/web ci`, `npm --prefix apps/web run build` and `cargo build --workspace --locked` in order. Rust embeds the generated web client.
2. Start `target/debug/amk-dashboard --offline` to inspect local reports without calling the AMK CLI. Use the printed loopback address. Check the actual AMK_REPO and SKYVEKTOR_REPO paths before interpreting an empty view.
3. For scoped memory, use the installed AMK tools in the relevant repository. For a new scripted run, use SkyVektor's own comparison workflow. Keep those implementations in their source repositories.
4. For a mobile change, follow MOBILE.md. Compare section order with contracts/mobile-v1/example.json. Test malformed data, import and search in both readers. Keep local reports out of Git.
5. For Windows or Linux, follow DESKTOP.md and test the window with `--offline --smoke-test`. Reuse the server library. Keep desktop dependencies in the apps/desktop workspace.
6. Run the validation commands in README.md. Distinguish simulator checks from physical device checks and report any unavailable platforms.
7. For live monitoring, read LIVE.md. Use Agentes → Diagnóstico de agentes to distinguish launcher detection, matching settings, Codex trust and actual turn delivery. Review the notification bell for grouped failures and silent turns. Check local priority, quiet hours and system permissions before diagnosing a missing banner. Mobile delivery requires a live pairing. Check MOBILE.md for the optional Android foreground service and provider prerequisites. Never register devices or transmit provider credentials on the user’s behalf without authorization. Check the scan count before interpreting memory warnings. Use memory-sync only for an explicitly authorized sync command. Check `amk-dashboard hooks status CLIENT` before wrapping a client. For requested automatic monitoring, install only the requested adapters, preserve existing handlers, leave trust decisions to the user and verify delivery in Agentes. Use `amk-dashboard track` around an already authorized task. Keep the scope of the underlying command unchanged. Never add command text to telemetry.
8. For live mobile access use Vincular móvil → Generar QR on the trusted LAN and Conectar → Escanear QR on the phone. Keep QR images and pairing files private. Revoke unexpected claims in the panel. Use Conectar → Usar archivo for reviews. A review is an external signal for a specific request, never permission to bypass tool policies. Do not approve on behalf of the operator. Test with synthetic subjects and temporary credentials.
9. For packaging, use the platform workflow in DESKTOP.md. Verify provenance before installing an update. Do not turn on recurring updates unless explicitly requested.
