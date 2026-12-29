# Agent Memory Studio for Windows, Linux and macOS

The desktop app runs the same Rust server and embedded React client as the web panel. [Tao](https://github.com/tauri-apps/tao) manages the window and [Wry](https://github.com/tauri-apps/wry) renders the interface with WebView2, WebKitGTK or WKWebView. Each launch starts its own server on a random loopback port. Closing the window ends that instance. No separate daemon, Node.js or Python interpreter is needed to launch Studio.

## Install a test build

Open a successful [Desktop workflow](https://github.com/ramongranda/agent-memory-studio/actions/workflows/desktop.yml) while signed in to GitHub. Download the artifact for your platform and unpack the artifact archive. Linux and Windows builds target x86-64. macOS packages are universal.

- **Windows** — Extract `agent-memory-studio-windows-x64.zip` into a writable folder and run `agent-memory-studio.exe`. The app uses the Microsoft Edge WebView2 Runtime.
- **Ubuntu 24.04 or newer** — In the directory containing the package, run `sudo apt install ./agent-memory-studio-linux-amd64.deb` and open Agent Memory Studio from the applications menu. The package uses GTK 3 and WebKitGTK 4.1. Remove it with `sudo apt remove agent-memory-studio`.

Studio looks in the current user's home directory under `workspaces/agent-memory-kit` and `workspaces/skyvektor`. Set `AMK_REPO` and `SKYVEKTOR_REPO` to point to other checkouts. On Windows, for example, run the following in PowerShell.

```powershell
$env:AMK_REPO = 'C:\src\agent-memory-kit'
$env:SKYVEKTOR_REPO = 'C:\src\skyvektor'
.\agent-memory-studio.exe --offline
```

Offline mode reads local files and skips external CLI calls. Launch without `--offline` to use the optional `amk` executable on PATH. The [source contracts](contracts/sources-v1.md) describe each input. Review exported files before sharing them.

## Build and test

Use current stable Rust, Node 24 and npm. On Windows use the MSVC Rust toolchain with Visual Studio C++ Build Tools and WebView2. On Ubuntu install `build-essential pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libxdo-dev`. From the repository root run the following commands.

```sh
npm --prefix apps/web ci
npm --prefix apps/web run build
cargo build --manifest-path apps/desktop/Cargo.toml --release --locked
cargo run --manifest-path apps/desktop/Cargo.toml --release --locked -- --offline --smoke-test
```

The smoke test opens a real window and exits successfully when the dashboard has rendered a metric and all eight navigation links. Linux CI runs it under Xvfb. The desktop workspace has its own lockfile so web-only builds can run without GTK or WebView2. On Ubuntu x86-64, first run `cargo build --release --locked --bin amk-dashboard --target-dir apps/desktop/target`, then run `sh apps/desktop/package-linux.sh` after building to create the Debian package.

## macOS

The [Desktop workflow](https://github.com/ramongranda/agent-memory-studio/actions/workflows/desktop.yml) builds Intel and Apple Silicon binaries, combines both slices, signs locally with an ad hoc identity and launches the bundle on an Intel Mac. Download the macOS universal artifact and extract the inner ZIP. The app contains the CLI in `Agent Memory Studio.app/Contents/MacOS/amk-dashboard`. The app does not have a Developer ID signature or Apple notarization. Follow your Mac's software policy.

## Verified installation and optional updates

Start from a trusted checkout. Use a current authenticated [GitHub CLI](https://github.com/cli/cli) with `gh attestation verify` support. The installers select the latest successful desktop push to main and require a matching source commit, workflow identity and GitHub-hosted runner. Missing or invalid provenance stops the installation. [GitHub build attestations](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations) establish provenance. Windows builds have no Authenticode signature.

| Platform | Verify package | Install or update for this user | Enable daily checks |
| --- | --- | --- | --- |
| Linux and macOS | `scripts/studio-update --verify-only` | `scripts/studio-update` | `scripts/studio-update --enable` |
| Windows PowerShell | `.\scripts\studio-update.ps1 -VerifyOnly` | `.\scripts\studio-update.ps1` | `.\scripts\studio-update.ps1 -Enable` |

Close Studio before upgrading. Choose one install method per computer. The Linux updater uses `~/.local/bin`, the macOS updater uses `~/Applications`, and the Windows updater uses `%LOCALAPPDATA%\AgentMemoryStudio`. These commands also install `amk-dashboard`. The scheduled check needs GitHub CLI access in the user's session. It downloads verified builds from main and therefore follows development builds. Each update takes effect on the next launch.

To disable scheduled checks use the corresponding command.

```sh
systemctl --user disable --now studio-update.timer
# macOS
launchctl bootout "gui/$(id -u)/io.github.ramongranda.studio-update"
```

```powershell
Unregister-ScheduledTask -TaskName 'Agent Memory Studio update'
```
