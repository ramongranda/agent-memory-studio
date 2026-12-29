# Agent Memory Studio for Windows and Linux

The desktop app runs the same Rust server and embedded React client as the web panel. [Tao](https://github.com/tauri-apps/tao) manages the window and [Wry](https://github.com/tauri-apps/wry) renders the interface with WebView2 or WebKitGTK. Each launch starts its own server on a random loopback port. Closing the window ends that instance. No separate daemon, Node.js or Python interpreter is needed to launch Studio.

## Install a test build

Open a successful [Desktop workflow](https://github.com/ramongranda/agent-memory-studio/actions/workflows/desktop.yml) while signed in to GitHub. Download the artifact for your platform and unpack the artifact archive. These are unsigned x86-64 test builds.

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

The smoke test opens a real window and exits successfully when the dashboard has rendered a metric and all eight navigation links. Linux CI runs it under Xvfb. The desktop workspace has its own lockfile so web-only builds can run without GTK or WebView2. On Ubuntu x86-64, run `sh apps/desktop/package-linux.sh` after building to create the Debian package.
