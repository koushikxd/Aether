#!/bin/bash
# Installs the latest Aether on macOS: curl -fsSL https://aether-notes-site.vercel.app/install.sh | bash
# Aether is not notarized, so a browser download gets a quarantine flag and Gatekeeper refuses to
# open it. curl sets no quarantine flag, so the app installed here opens like any other.
set -euo pipefail

repo="https://github.com/koushikxd/Aether"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This installer is for macOS. Download Aether for your system at https://aether-notes-site.vercel.app" >&2
  exit 1
fi

# uname -m reports x86_64 in a Terminal running under Rosetta, so ask the hardware.
if [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = "1" ]; then
  arch="aarch64"
else
  arch="x64"
fi

if pgrep -xq Aether; then
  echo "Aether is running. Quit it, then run this again." >&2
  exit 1
fi

# The Latest release is desktop's, and its URL redirects to the tag, e.g. .../tag/v1.2.0.
tag="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$repo/releases/latest")"
tag="${tag##*/}"
version="${tag#v}"
dmg="Aether_${version}_${arch}.dmg"

tmp="$(mktemp -d)"
mnt="$tmp/mnt"
cleanup() {
  hdiutil detach "$mnt" -quiet 2>/dev/null || true
  rm -rf "$tmp"
}
trap cleanup EXIT

echo "Downloading Aether $version for $([ "$arch" = aarch64 ] && echo "Apple Silicon" || echo "Intel")..."
curl -fL --progress-bar -o "$tmp/$dmg" "$repo/releases/download/$tag/$dmg"
hdiutil attach "$tmp/$dmg" -nobrowse -readonly -noautoopen -mountpoint "$mnt" -quiet

# Admin accounts can write to /Applications; standard accounts get their own Applications folder.
dest="/Applications"
if [ ! -w "$dest" ]; then
  dest="$HOME/Applications"
  mkdir -p "$dest"
fi

rm -rf "$dest/Aether.app"
ditto "$mnt/Aether.app" "$dest/Aether.app"

echo "Installed Aether $version in $dest. Opening it now."
open "$dest/Aether.app"
