import { expect, test } from "./app";
import { isKeyText } from "./fake-vault";
import contract from "../../src-tauri/src/pages/listed_pages.json" with { type: "json" };
import newPageNames from "../../src-tauri/src/pages/new_page_names.json" with { type: "json" };
import keyTexts from "../../src-tauri/src/vault_key_texts.json" with { type: "json" };
import settingsFiles from "../../src-tauri/src/settings_files.json" with { type: "json" };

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

test("the fake backend reads settings files the way the Rust core does", async ({
  app,
}) => {
  await app.seed({});

  const read = await app.page.evaluate(
    (cases) =>
      cases.map(({ file }) => {
        const fake = window.aetherFake;
        if (!fake) throw new Error("Fake backend missing");
        fake.files[".aether/settings.json"] = file;
        return fake.readSettingsFile();
      }),
    settingsFiles,
  );

  expect(read).toEqual(settingsFiles.map(({ settings }) => settings));
});

test("the fake backend names new pages the way the Rust core does", async ({
  app,
}) => {
  await app.seed({});

  const created = await app.page.evaluate(
    (cases) =>
      cases.map(({ files, parent }) => {
        const fake = window.aetherFake;
        if (!fake) throw new Error("Fake backend missing");
        for (const path of Object.keys(fake.files)) delete fake.files[path];
        Object.assign(fake.files, files);
        return fake.createUntitled(parent);
      }),
    newPageNames,
  );

  expect(created).toEqual(newPageNames.map(({ result }) => result));
});

test("the fake backend accepts private-page key texts the way the Rust core does", () => {
  for (const [text, wellFormed] of keyTexts) {
    expect(isKeyText(String(text)), JSON.stringify(text)).toBe(wellFormed);
  }
});
