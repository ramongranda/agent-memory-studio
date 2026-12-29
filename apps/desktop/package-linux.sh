#!/bin/sh
set -eu
cd "$(dirname "$0")"
out=target/package
mkdir -p "$out"
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
install -Dm755 target/release/agent-memory-studio "$root/usr/bin/agent-memory-studio"
install -Dm755 target/release/amk-dashboard "$root/usr/bin/amk-dashboard"
install -Dm644 agent-memory-studio.desktop "$root/usr/share/applications/agent-memory-studio.desktop"
install -Dm644 ../ios/Sources/Assets.xcassets/AppIcon.appiconset/AMK.png "$root/usr/share/pixmaps/agent-memory-studio.png"
install -Dm644 ../../LICENSE "$root/usr/share/doc/agent-memory-studio/copyright"
mkdir "$root/DEBIAN"
cat > "$root/DEBIAN/control" <<CONTROL
Package: agent-memory-studio
Version: 0.2.0
Architecture: amd64
Maintainer: Ramon Granda <ramongranda@users.noreply.github.com>
Depends: libc6 (>= 2.39), libgtk-3-0t64, libwebkit2gtk-4.1-0
Description: Desktop dashboard for Agent Memory Kit and SkyVektor
CONTROL
dpkg-deb --root-owner-group --build "$root" "$out/agent-memory-studio-linux-amd64.deb"
