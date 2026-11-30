#!/bin/sh
# Builds the git2 spike for Android, runs it on the adb-connected phone, and
# writes the output to android-device/core-result.txt.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/env.sh"
cd "$HERE/../git2-sync"
BINS=$(cargo test --target aarch64-linux-android --no-run --message-format=json 2>/dev/null \
  | grep -o '"executable":"[^"]*"' | cut -d'"' -f4)
D=/data/local/tmp/aether-spike
adb shell mkdir -p $D
OUT="$HERE/core-result.txt"
{
  echo "device: $(adb shell getprop ro.product.model) Android $(adb shell getprop ro.build.version.release)"
  for b in $BINS; do
    name=$(basename "$b")
    adb push "$b" $D/ >/dev/null
    echo "=== $name"
    # The CLI-comparison tests need a git binary, which Android lacks.
    adb shell "cd $D && TMPDIR=$D ./$name --test-threads=1 --skip ls_files_cached_ignored --skip merge_file_matches_git_cli_markers 2>&1" || true
  done
} | tee "$OUT"
