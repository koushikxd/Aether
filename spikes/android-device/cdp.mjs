// Evaluates a JS expression in the app's WebView on the phone, over the
// DevTools port forwarded by `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`.
import { chromium } from "@playwright/test";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333");
const page = browser.contexts()[0].pages()[0];
const result = await page.evaluate(process.argv[2]);
console.log(
  typeof result === "string" ? result : JSON.stringify(result, null, 2),
);
await browser.close();
