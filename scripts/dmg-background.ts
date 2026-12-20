import { $ } from "bun";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const dmgDir = join(import.meta.dir, "../src-tauri/dmg");
const workDir = await mkdtemp(join(tmpdir(), "dmg-background-"));
const browser = await chromium.launch();

for (const scale of [1, 2]) {
  const page = await browser.newPage({
    viewport: { width: 640, height: 400 },
    deviceScaleFactor: scale,
  });
  await page.goto(`file://${join(dmgDir, "background.html")}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(workDir, `${scale}x.png`) });
}
await browser.close();

const pixelsPerInch = ["-set", "units", "PixelsPerInch", "-set", "density"];
const retinaTiffArgs = [
  join(workDir, "1x.png"),
  ...pixelsPerInch,
  "72",
  "(",
  join(workDir, "2x.png"),
  ...pixelsPerInch,
  "144",
  ")",
  "-compress",
  "lzw",
  join(dmgDir, "background.tiff"),
];
await $`magick ${retinaTiffArgs}`.quiet();
