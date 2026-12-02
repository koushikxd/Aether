#!/bin/sh
# Reseeds the fixture, launches the app, opens the test page full width.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
"$HERE/seed.sh" >/dev/null
adb shell monkey -p com.aether.app -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 4
PID=$(adb shell pidof com.aether.app)
adb forward tcp:9333 localabstract:webview_devtools_remote_$PID >/dev/null
# The desktop sidebar takes most of a phone screen; hide it until the mobile shell exists.
node "$HERE/cdp.mjs" '(() => {
  [...document.querySelectorAll("*")].find(e => e.childElementCount === 0 && e.textContent.trim() === "Typing test").click();
  // A style rule, not an inline style: React re-renders would drop an inline one.
  const st = document.createElement("style");
  st.textContent = "div[class^=\"relative transition-all duration-500\"]{display:none !important} body{padding-top:36px !important}";
  document.head.appendChild(st);
  return "opened";
})()'
