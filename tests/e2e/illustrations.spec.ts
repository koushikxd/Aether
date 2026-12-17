import type { Locator } from "@playwright/test";
import { expect, test } from "./app";

async function expectSvgMask(illustration: Locator) {
  await expect(illustration).toBeVisible();
  const mask = await illustration.evaluate(
    (el) => getComputedStyle(el).maskImage,
  );
  const url = /url\("(.+)"\)/.exec(mask)?.[1];
  if (!url) throw new Error(`no mask image on the illustration: ${mask}`);
  const response = await illustration.page().request.get(url);
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toContain("image/svg+xml");
}

test("welcome screen shows a stack of books", async ({ app }) => {
  await app.bootWithoutWorkspace();
  await expectSvgMask(app.page.getByRole("img", { name: "Stack of books" }));
});
