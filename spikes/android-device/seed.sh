#!/bin/sh
# Copies fixture/ into the debug app's private data dir as its workspace and
# points the app at it. Needs a debug build (run-as).
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
PKG=com.aether.app
DATA=/data/user/0/$PKG
WS=$DATA/workspace
adb shell am force-stop $PKG
adb shell run-as $PKG mkdir -p $WS
for f in "$HERE"/fixture/*.md; do
  adb exec-in run-as $PKG sh -c "cat > '$WS/$(basename "$f")'" < "$f"
done
printf '{\n  "workspace": "%s"\n}\n' "$WS" | adb exec-in run-as $PKG sh -c "cat > $DATA/config.json"
adb shell run-as $PKG ls -la $WS
