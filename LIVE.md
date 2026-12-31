# Studio activity, pairing and reviews

## Notification center

The bell in the local web and desktop header opens **Notificaciones**. Read flags follow you across sections and reloads. Mark individual groups or all groups as read. Following an alert opens **Agentes** or **Memoria** and marks it as read. Delivery stays on the device.

- The shared live poll groups task failures and interrupted manual trackers by client, task kind and status over the last 24 hours. Each group shows the latest time and occurrence count. A newer event marks the group unread again. The server calculates `agent.live.v1.alerts` before limiting visible history to 32 tasks. Past failures remain visible until they expire.
- A silent automatic turn raises a warning after two minutes without events when that client has no running turn and its latest signal is silent. New activity or a terminal event clears the warning. A disconnected panel identifies stale activity.
- For an existing memory sync command, use `amk-dashboard track local memory-sync -- COMMAND [ARGS]` in place of running it directly. The wrapper runs that command once. A failed exit is reported as a memory sync failure. Choose `sync` for unrelated transfers. Studio cannot observe unregistered external sync jobs.
- Loading or refreshing the overview checks the AMK inventory within the existing graph limits. With `STUDIO_VAULT` configured, the panel flags Markdown filenames containing `.sync-conflict-` and ordered Git merge markers. **Memoria** labels affected notes. These are review candidates, including possible examples in code blocks. Compare both versions in your sync tool before making edits. Studio never modifies the vault. Check the scanned count for incomplete coverage.

Only scoped note indices and a scanned count are added to the overview. Portable reports exclude those details. Paired readers receive grouped task alerts and use their own [mobile settings](MOBILE.md#local-notifications).

### Delivery and history

Open **Preferencias de avisos** inside the bell. Delivery is opt-in. Choose **Solo fallos** for explicit failures or **Todos los avisos** to include missing signals, interruptions and possible memory conflicts. Quiet hours use whole hours on the local clock and default to 22:00–07:00. Equal hours disable silence. The first snapshot establishes a baseline. Each later update can trigger one generic banner, subject to system permission. Muted events stay in the history and are not replayed later. The local panel must remain open.

**Historial local** retains up to 100 observed entries, including resolved events. Entries contain a generated title, event key and timestamp. **Borrar historial** clears the archive. Current alerts are independent and may be archived again after reloading. The web client stores settings, read flags and history in browser storage for its origin, including the port. The native desktop app uses `desktop-alerts.json` in the Studio state directory, independent of the window's temporary port. The desktop bridge accepts only fixed notification categories for display via [notify-rust](https://github.com/hoodie/notify-rust). Web and desktop settings are independent. If both are open, enable delivery in only one to avoid duplicate banners.


## Agent diagnostics

Open **Agentes → Diagnóstico de agentes** in the local web or desktop panel. Select **Comprobar de nuevo** after changing the setup. The diagnostic is independent of historical benchmark scores.

- **Detectado** means the Studio process found a client launcher on its PATH. Desktop launchers and terminals can have different environments. This does not verify login or model access.
- **Configurado** means the Studio handlers match the CLI beside the panel executable. JSON files may contain additional hooks. The OpenCode file must match exactly. A different configuration can be intentional. Expand the client guide before changing it.
- **Pendiente de autorización** appears only when Codex reports an untrusted or modified Studio command. Review the commands in `/hooks` yourself. A disabled handler, unavailable metadata and offline mode have separate guidance.
- **Activo ahora** comes from automatic turn events. Manual tasks do not count. The panel selects a running turn first, otherwise the most recent signal per client, before limiting the task history to 32 entries.

The protected loopback endpoint `GET /api/v1/agents` returns `agent.diagnostics.v1` with detection, settings and permission states. On opening the view or refreshing it, Studio can run `codex app-server` in the user's home directory for up to five seconds to request `hooks/list`. It never starts a model turn or grants trust. Use `--offline` to skip this subprocess. No file paths, commands or raw settings are returned. The five-second live poll uses `agent.live.v1.signals` without launching any clients. The diagnostic is excluded from portable and paired reports.

## Automatic turns

Use the installed CLI at a stable path. Run only the commands for the clients you want to monitor. A user-level adapter covers all projects opened with that client.

```sh
amk-dashboard hooks install codex
amk-dashboard hooks install copilot
amk-dashboard hooks install claude
amk-dashboard hooks install opencode
```

Restart each client. In Codex, review the new commands in [`/hooks`](https://learn.chatgpt.com/docs/hooks) before trusting them. Studio never grants trust. Open **Agentes**, start a turn and look for **Turno automático**. A configured file alone does not confirm delivery.

| Client | Default file | Signals |
|---|---|---|
| Codex | `~/.codex/hooks.json` | Prompt, tool completion, stop, interrupt, session end |
| GitHub Copilot CLI | `~/.copilot/hooks/agent-memory-studio.json` | Prompt, tool completion, agent stop, session end |
| [Claude Code](https://code.claude.com/docs/en/hooks) | `~/.claude/settings.json` | Prompt, tool completion, stop, failure, interrupt, session end |
| [OpenCode](https://opencode.ai/docs/plugins/) | `~/.config/opencode/plugins/agent-memory-studio.js` | Busy, retry, idle, error |

Studio respects `CODEX_HOME`, `COPILOT_HOME`, `CLAUDE_CONFIG_DIR` and `OPENCODE_CONFIG_DIR` (otherwise `XDG_CONFIG_HOME/opencode`). Use absolute paths. For an existing file, use `amk-dashboard hooks print codex` and merge only the relevant entries into the client's hooks list, preserving ECC and other handlers. Substitute your client name throughout. Avoid duplicate registrations.

- `amk-dashboard hooks status codex` compares the file with the exact generated configuration for this executable.
- Set `STUDIO_AUTO=0` in the client's environment before launching it to pause collection. Leave manual tracking available for specific commands.
- `amk-dashboard hooks remove codex` removes only an unchanged Studio file. Remove manually merged entries individually. Restart after changes.

Each client session has one active turn. **Sin señal** means more than two minutes without an event. A later tool event can restore the running state. A normal stop means the client ended its turn and does not establish whether the task succeeded. Interruptions and explicit failure events are shown separately. Clients without a turn ID cannot distinguish delayed events within a session. Avoid wrapping a monitored client with `track` unless you want an additional task.

Hooks process JSON locally on standard input, ignore malformed or oversized payloads (over 1 MiB) and return no instructions to the client. The OpenCode plugin forwards only the session ID. Studio stores a SHA-256 digest of the session in the active filename and a digest of the turn ID when available. Completed turns use random filenames. Only client, kind, timestamps and status reach the activity API or a paired reader. Studio never saves prompt text, tool arguments, responses or raw IDs. Collection works with the panel closed. The same 24-hour display window and cleanup on new tasks apply to both modes.

## Track a task

Open **Agentes** in the web or desktop panel. To register an execution, wrap a command you already intend to run. For example, from a Rust checkout run the following.

```sh
amk-dashboard track codex test -- cargo test --locked
```

The wrapper forwards the command's standard streams and exit code. Agent labels are self-reported. Supported labels are `codex`, `copilot`, `opencode`, `claude` and `local`. Task kinds are `build`, `test`, `review`, `analysis`, `sync`, `memory-sync` and `deploy`. Studio does not discover unrelated processes or capture arguments, output or prompts.

The tracker records the label, kind, timestamps and status in `~/.agent-memory-studio/tasks`. Set `STUDIO_STATE` to change the parent directory for all Studio processes. The tracker writes every three seconds. A gap longer than 15 seconds marks a running task as interrupted. That status describes the tracker only. A child process could still be running. The panel shows up to 32 entries from the last 24 hours, with running tasks first. Old tracker files are cleaned up on the next tracked execution.

## Read the unified API

Use the loopback address printed by `amk-dashboard`. The client sends the `x-amk-dashboard` header for all local API calls. The following example assumes port 4178.

```sh
curl -fsS -H 'x-amk-dashboard: 1' http://127.0.0.1:4178/api/v1/live
```

`agent.live.v1` returns the observation time, registered tasks and source summaries for AMK, SkyVektor and [Agent DevOps Kit](https://github.com/ramongranda/agent-devops-kit). Studio refreshes every five seconds while the local panel is open. The dates on the source cards refer to the underlying files. An old diagnostic can remain visible when a service is unavailable.

DevOps Kit's `doctor --json` contacts configured services using your credentials. Studio never schedules that call. To display an existing report, set `STUDIO_DEVOPS_REPORT` to its absolute path or place it in `~/.agent-memory-studio/devops.json`. To explicitly refresh it from a trusted shell on Linux or macOS with DevOps Kit installed, run the following.

```sh
mkdir -p "$HOME/.agent-memory-studio"
(umask 077 && agent-devops-kit doctor --json > "$HOME/.agent-memory-studio/devops.json")
```

Checks are aggregated into ok, error and skip counts. Names and diagnostic details are omitted. An unsuccessful exit can still produce a valid diagnostic. The dashboard does not contact the services or read their tokens.

For [Agent Model Router](https://github.com/ramongranda/agent-model-router), run `amr doctor --publish` (or start `amr serve`) to write a sanitized `agent.router.v1` snapshot to `~/.agent-memory-studio/router.json` (or set `STUDIO_ROUTER_REPORT`). Studio displays connected providers, discovered models, the active mode, the 16-task evaluation matrix, AMK memory link and estimated token savings in **Agentes** and in paired mobile snapshots. The **Reevaluar modelos** control in **Agentes** (`POST /api/v1/router/reevaluate`, requiring `x-amk-dashboard: 1`) lets you re-run `amr evaluate --mode <mode> --publish` on demand across all four optimization modes: `economy` (**Ahorro**), `balanced` (**Equilibrado**), `quality` (**Calidad**), and `military` (**Grado militar**, prioritizing maximum quality and full ECC verification over cost or latency).

## Pair an Android or iOS reader

### Scan a QR code

1. On a trusted private network, open the live web or desktop panel and choose **Vincular móvil**. Select the workstation address reachable from the phone and press **Generar QR**. Loopback is for local tests only.
2. On the phone, choose **Conectar → Escanear QR** and allow camera access. Scan only your own panel. Keep the code out of recordings, chat and shared screens. Anyone who sees it and can reach the listener can claim it first.
3. Check **Invitación canjeada**. Close the dialog to keep reading. Reopen **Vincular móvil** to cancel a pending invitation or **Revocar acceso** to stop the session. If the wrong device claims it or the response is lost, revoke and generate a new code.

The panel opens one temporary HTTPS listener on the selected interface and a dynamic port. The QR carries an agent.qr.v1 invitation with the certificate and a single-use ticket valid for two minutes. The app checks the certificate and exchanges the ticket via POST /v1/claim for a separate read credential. No pairing file is created. The session ends one hour after generation at the latest, or when the panel server stops. Closing a browser tab can leave that server running. Reviews always require a separate file.

### Connect with a file

1. On a trusted private network choose the computer's private IPv4 address and an unused port. Replace the example address with your own. Create the file in a private folder outside any repository.
2. Keep the command running. Transfer the generated JSON privately to your device and select **Conectar → Usar archivo**. Only open a file from the computer you intend to pair with.
3. Delete both copies after pairing. Anyone with the file and network access can use its capability until expiry. Close the command with Ctrl+C to revoke access on every device. **Desconectar** stops the local reader and requests removal of its active remote subscription.

```sh
amk-dashboard pair 192.168.1.20:4699 "$HOME/studio.pair.json"
```

Each session uses a fresh TLS certificate and random bearer token. No public or wildcard IPv4 bind is accepted. The dashboard itself stays on loopback. The pairing listener serves the mobile report at `GET /v1/mobile` and accepts optional [background alert registrations](MOBILE.md#background-alerts) at `POST /v1/push`. Read mode rejects decisions. The report includes activity labels and aggregate DevOps counts in **Agentes**. The mobile app polls every five seconds in the foreground for up to an hour. When disconnected it retains the last report in memory and marks the connection state. File import remains available independently.

For a USB-connected test Android device, use `adb reverse tcp:4699 tcp:4699` and bind Studio to `127.0.0.1:4699`. Remove the forwarding rule with `adb reverse --remove tcp:4699` afterwards.

## Request one decision

Use a separate session for one short, non-sensitive request. The subject appears on the phone and may appear in shell history. Use a new private file each time.

```sh
amk-dashboard review 192.168.1.20:4700 "$HOME/review.pair.json" "Review the Studio test plan for revision abc123"
```

Open the file with **Conectar → Usar archivo**. Confirm approval or rejection. The first valid decision wins. The session expires after five minutes. It exposes the review subject without the normal dashboard data. The command exits successfully only after an affirmative decision. Rejection, timeout and cancellation fail closed. Studio does not run a remote command, identify the human holding the file, approve a GitHub pull request or override any repository permission. Check the original terminal if delivery is uncertain.

## Explore memory and skills

**Memoria** uses the scoped AMK inventory. Set `STUDIO_VAULT` to its matching local Markdown vault to enable relationship discovery. Studio scans up to 500 inventory entries under the matching project scope and up to 8 MB total. Only links between known notes are returned. The graph understands simple wikilinks, aliases and heading fragments. It is not a full Markdown parser.

**Skills** uses `GET /api/v1/skills` on loopback. It reads descriptions from AMK, SkyVektor, [ECC](https://github.com/affaan-m/ECC) and Studio. Set `ECC_REPO` and `STUDIO_REPO` when the checkouts are outside `~/workspaces`. It compares direct SKILL.md copies for Codex, Copilot, OpenCode and Claude. Plugin discovery is separate. Favorites belong to the current web origin and can reset with a new port or private session. Use the [AMK installer](https://github.com/ramongranda/agent-memory-kit/blob/main/docs/skills.md) to modify managed copies. Catalog browsing never executes a skill or installs a hook.
