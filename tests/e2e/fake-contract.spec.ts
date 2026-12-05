import { expect, test } from "./app";
import contract from "../../src-tauri/src/pages/listed_pages.json" with { type: "json" };

function byId(pages: { id: string }[]) {
  return new Map(pages.map((page) => [page.id, page]));
}

test("the fake backend lists pages the way the Rust core does", async ({
  app,
}) => {
  await app.seed(contract.files);

  const listed = await app.page.evaluate(() =>
    (window.aetherFake?.listPages() ?? []).map(({ id, title, preview }) => ({
      id,
      title,
      preview,
    })),
  );

  expect(byId(listed)).toEqual(byId(contract.pages));
  await app.screenshot("fake-contract-listing");
});
