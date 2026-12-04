import {
  expect,
  test as base,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
} from "@playwright/test";
import type { Editor } from "@tiptap/core";
import type { BackendEvents } from "../../src/types/events";
import type { FakeBackend, FakeCall, FakeFiles } from "./fake-backend";
import type { FakeVaultSeed } from "./fake-vault";

/** Where a workspace keeps its settings, relative to its root. */
export const SETTINGS = ".aether/settings.json";

/** A vault key the fake accepts: 32 bytes, as Rust's Key::parse requires. */
export const VAULT_KEY =
  "aether-key-c2VjcmV0LWtleS1mb3ItdGVzdHMtb25seS0xMjM0NTY";

/** What mockConvertFileSrc("macos") gives for a file in the fake workspace. */
export function displayUrl(path: string): string {
  return `asset://localhost/${encodeURIComponent(`/fake/workspace/${path}`)}`;
}

// A dev server that reloaded after an edit adds `?t=<time>` to the src
const APP_ENTRY = /<script type="module" src="\/src\/main\.tsx(?:\?t=\d+)?">/;
const FAKE_BACKEND =
  '<script type="module" src="/tests/e2e/fake-backend.ts"></script>';

type FakeState = Pick<FakeBackend, "files" | "calls" | "unhandled">;

// Booting is not what a spec tests. Parallel workers on a busy machine, or
// a dev server re-transforming edited modules, can keep the first paint
// past the default 5 s.
const BOOT_TIMEOUT = 20_000;

// Under load the dev server can reset a connection the browser reuses
// (seen as ECONNRESET in full runs); a second request opens a new one.
async function fetchIndex(route: Route) {
  try {
    return await route.fetch();
  } catch (error) {
    if (!String(error).includes("ECONNRESET")) throw error;
    return route.fetch();
  }
}

// Module scripts run in document order, so the fake is installed before the
// app's first invoke(). Nothing in src/ references the fake.
async function injectFakeBackend(route: Route) {
  const response = await fetchIndex(route);
  const html = await response.text();
  if (!APP_ENTRY.test(html)) {
    throw new Error(`index.html no longer matches ${APP_ENTRY}`);
  }
  await route.fulfill({
    response,
    body: html.replace(APP_ENTRY, (entry) => `${FAKE_BACKEND}\n${entry}`),
  });
}

function setSeed(files: FakeFiles) {
  window.aetherFakeSeed = files;
}

export class AetherApp {
  readonly editor: Locator;
  readonly sidebar: Locator;
  /** The command menu (Cmd+K). */
  readonly menu: Locator;
  /** Shows once a workspace has loaded: the sidebar, or on a phone the mobile shell. */
  private readonly loaded: Locator;
  private booted = false;

  constructor(
    readonly page: Page,
    private readonly testInfo: TestInfo,
  ) {
    this.editor = page.locator(".ProseMirror");
    this.sidebar = page.locator("[data-sidebar]");
    this.menu = page.locator("[data-command-menu]");
    this.loaded = page.locator("[data-sidebar], [data-mobile-shell]").first();
  }

  /** Gives the fake workspace a vault; call before `seed`. */
  async seedVault(vault: FakeVaultSeed) {
    await this.page.addInitScript((seed) => {
      window.aetherFakeVault = seed;
    }, vault);
  }

  /** Fills the fake workspace (keys like `a/b/Note.md`) and boots the app. */
  async seed(files: FakeFiles) {
    await this.page.route((url) => url.pathname === "/", injectFakeBackend);
    await this.page.addInitScript(setSeed, files);
    await this.page.goto("/");
    this.booted = true;
    await expect(this.loaded).toBeVisible({ timeout: BOOT_TIMEOUT });
  }

  /**
   * Boots with no workspace chosen, on the welcome screen. `files` are what
   * any folder the user then picks holds.
   */
  async bootWithoutWorkspace(files: FakeFiles = {}) {
    await this.page.route((url) => url.pathname === "/", injectFakeBackend);
    await this.page.addInitScript(setSeed, files);
    await this.page.addInitScript(() => {
      window.aetherFakeNoWorkspace = true;
    });
    await this.page.goto("/");
    this.booted = true;
  }

  /** Reloads the page; the fake workspace keeps its current files. */
  async reload() {
    await this.page.addInitScript(setSeed, await this.files());
    await this.page.reload();
    await expect(this.loaded).toBeVisible({ timeout: BOOT_TIMEOUT });
  }

  /** Unfolds the editor header's page actions, which start folded. */
  async showPageActions() {
    // The fold is saved, so an earlier step may have left them open
    const toggle = this.page.getByRole("button", {
      name: /^(Show|Hide) page actions$/,
    });
    if ((await toggle.getAttribute("aria-expanded")) === "false") {
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      // The buttons slide in; a menu opened mid-slide is placed for where its
      // trigger was, then jumps when it next repositions
      await this.page
        .locator(".page-actions")
        .evaluate((row) =>
          Promise.allSettled(
            row.getAnimations({ subtree: true }).map((a) => a.finished),
          ),
        );
    }
  }

  /** A page's row in the sidebar tree (not its Pinned copy) by its exact label. */
  row(name: string): Locator {
    return this.sidebar
      .locator("[data-page-tree]")
      .getByRole("button", { name, exact: true });
  }

  /** Shows the sub-pages of a sidebar row; pages start collapsed. */
  async expand(name: string) {
    const row = this.row(name);
    if ((await row.getAttribute("aria-expanded")) === "false") {
      await row.locator("[data-sub-pages-toggle]").click();
    }
    await expect(row).toHaveAttribute("aria-expanded", "true");
  }

  /** Clicks a sidebar row and waits for its page's title in the editor. */
  async openRow(name: string) {
    await this.row(name).click();
    await expect(this.editor.locator("h1").first()).toHaveText(name);
  }

  /** Right-clicks a sidebar row and picks `item` from its menu. */
  async rowMenu(name: string, item: string) {
    await this.row(name).click({ button: "right" });
    await this.page.getByRole("menuitem", { name: item, exact: true }).click();
  }

  /** How far a row's label sits from the left: a sub-page's is further in. */
  async indent(name: string): Promise<number> {
    const box = await this.row(name)
      .getByText(name, { exact: true })
      .boundingBox();
    if (!box) throw new Error(`${name} is not visible`);
    return box.x;
  }

  async openMenu() {
    await this.page.keyboard.press("ControlOrMeta+k");
    await expect(this.menu.getByRole("textbox")).toBeFocused();
  }

  async openSettings() {
    await this.page.getByRole("button", { name: /^Settings/ }).click();
  }

  async closeSettings() {
    await this.page
      .getByRole("dialog", { name: "Settings" })
      .getByRole("button", { name: "Close" })
      .click();
  }

  /** Drags a sidebar row onto another with the pointer, as dnd-kit expects. */
  async drag(source: string, target: string) {
    const from = await this.row(source).boundingBox();
    const to = await this.row(target).boundingBox();
    if (!from || !to) throw new Error("drag rows are not visible");
    const { mouse } = this.page;
    await mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await mouse.down();
    await mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, {
      steps: 3,
    });
    await mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await mouse.up();
  }

  /** Opens a page by id, the way the backend does for CLI and drag-drop. */
  async open(id: string) {
    await this.emit("select-page", id);
  }

  async emit<K extends keyof BackendEvents>(
    event: K,
    payload: BackendEvents[K],
  ): Promise<void>;
  /** Tauri's own events, such as `tauri://drag-drop`. */
  async emit(event: `tauri://${string}`, payload: unknown): Promise<void>;
  async emit(event: string, payload: unknown) {
    await this.page.evaluate(
      ([name, data]) => window.aetherFake?.emit(name, data),
      [event, payload] as const,
    );
  }

  /**
   * Writes a file as another program (the CLI) would, and reports it like
   * the watcher: a page as `file-change`, the settings file as `settings-changed`.
   */
  async writeExternally(path: string, content: string) {
    await this.page.evaluate(
      ([file, text]) => window.aetherFake?.writeExternally(file, text),
      [path, content] as const,
    );
  }

  /** Makes the next file-picker dialog return this path (or paths). */
  async pickFile(path: string | string[]) {
    await this.page.evaluate((picked) => {
      if (window.aetherFake) window.aetherFake.pickedFile = picked;
    }, path);
  }

  /** Makes calls to `cmd` wait, like a slow backend, until `release(cmd)`. */
  async hold(cmd: string) {
    await this.page.evaluate((name) => window.aetherFake?.hold(name), cmd);
  }

  /** Runs the held calls to `cmd` in order and stops holding it. */
  async release(cmd: string) {
    await this.page.evaluate((name) => window.aetherFake?.release(name), cmd);
  }

  /**
   * Before `seed`: answers each command in `answers` with its value instead of
   * the fake backend, for commands the fake answers only with demo data.
   */
  async answer(answers: Record<string, unknown>) {
    await this.page.addInitScript((fixed) => {
      type Invoke = (cmd: string, args: unknown, options: unknown) => unknown;
      const internals: Record<string, unknown> = {};
      let inner: Invoke | undefined;
      // mockIPC assigns invoke onto an existing __TAURI_INTERNALS__
      Object.defineProperty(internals, "invoke", {
        configurable: true,
        get: () => (cmd: string, args: unknown, options: unknown) =>
          cmd in fixed
            ? Promise.resolve(fixed[cmd])
            : inner?.(cmd, args, options),
        set: (fn: Invoke) => {
          inner = fn;
        },
      });
      Object.assign(window, { __TAURI_INTERNALS__: internals });
    }, answers);
  }

  /** Makes later calls to `cmd` reject with `message`. */
  async fail(cmd: string, message: string) {
    await this.page.evaluate(
      ([name, text]) => window.aetherFake?.fail(name, text),
      [cmd, message] as const,
    );
  }

  /** Undoes `fail`: later calls to `cmd` succeed again. */
  async recover(cmd: string) {
    await this.page.evaluate((name) => window.aetherFake?.recover(name), cmd);
  }

  /**
   * Presses Android's system Back. Resolves to false when the app left Back
   * to Android, which closes the app.
   */
  async pressBack(): Promise<boolean> {
    return this.page.evaluate(() => window.aetherFake?.pressBack() ?? false);
  }

  /** The token and commit author saved on the fake device. */
  async gitAccount(): Promise<Pick<FakeBackend, "gitToken" | "gitAuthor">> {
    return this.page.evaluate(() => ({
      gitToken: window.aetherFake?.gitToken ?? null,
      gitAuthor: window.aetherFake?.gitAuthor ?? null,
    }));
  }

  /** Saves a token and commit author on the fake device, as a clone does. */
  async setGitAccount(account: Pick<FakeBackend, "gitToken" | "gitAuthor">) {
    await this.page.evaluate((saved) => {
      if (!window.aetherFake) return;
      window.aetherFake.gitToken = saved.gitToken;
      window.aetherFake.gitAuthor = saved.gitAuthor;
    }, account);
  }

  /** Answers the latest held call to `cmd` while the earlier ones keep waiting. */
  async releaseLatest(cmd: string) {
    await this.page.evaluate(
      (name) => window.aetherFake?.releaseLatest(name),
      cmd,
    );
  }

  /** Every backend call so far, optionally filtered by command name. */
  async calls(cmd?: string): Promise<FakeCall[]> {
    const { calls } = await this.state();
    return cmd ? calls.filter((c) => c.cmd === cmd) : calls;
  }

  /** The text last copied to the clipboard. */
  async clipboard(): Promise<unknown> {
    return (await this.calls("copy_to_clipboard")).pop()?.args.text;
  }

  /** Markdown of the latest `save_page` call for this page id. */
  async savedMarkdown(id: string): Promise<string | undefined> {
    const saves = await this.calls("save_page");
    const content = saves.filter((c) => c.args.id === id).pop()?.args.content;
    return typeof content === "string" ? content : undefined;
  }

  /**
   * The selection as the editor sees it: the selected text, the text of the
   * block it starts in, and its offset there. The editor takes in page
   * selection changes asynchronously, so wait for this before acting on a new
   * selection, a caret moved by arrow keys included.
   */
  async editorSelection(): Promise<{
    text: string;
    block: string;
    offset: number;
    /** The type of a whole selected node, such as an image; null for text. */
    node: string | null;
  }> {
    return this.page.evaluate(() => {
      // TipTap keeps the editor on its editable element
      const editor = document.querySelector<HTMLElement & { editor?: Editor }>(
        ".ProseMirror",
      )?.editor;
      if (!editor) throw new Error("No editor on the page");
      const { doc, selection } = editor.state;
      return {
        text: doc.textBetween(selection.from, selection.to),
        block: selection.$from.parent.textContent,
        offset: selection.$from.parentOffset,
        node:
          selection.toJSON().type === "node"
            ? (doc.nodeAt(selection.from)?.type.name ?? null)
            : null,
      };
    });
  }

  /** Selects `text` the way a drag over it would, and waits for the editor to take it in. */
  async select(text: string) {
    await this.editor.evaluate((root, target) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(target) ?? -1;
        if (at >= 0) {
          getSelection()?.setBaseAndExtent(node, at, node, at + target.length);
          return;
        }
      }
      throw new Error(`"${target}" is not in the editor`);
    }, text);
    await expect
      .poll(async () => (await this.editorSelection()).text)
      .toBe(text);
  }

  /** Puts the caret at the end of the block whose text is `block`. */
  async caretAtEnd(block: string) {
    await this.editor.getByText(block, { exact: true }).click();
    await expect
      .poll(async () => (await this.editorSelection()).block)
      .toBe(block);
    await this.page.keyboard.press("End");
  }

  /** Types `typed` at the end of the block whose text is `block`. */
  async typeAtEnd(block: string, typed: string) {
    await this.caretAtEnd(block);
    await this.page.keyboard.type(typed);
  }

  /** Runs the slash menu entry `query` in a new block below `block`. */
  async slash(block: string, query: string) {
    await this.caretAtEnd(block);
    await this.page.keyboard.press("Enter");
    await this.page.keyboard.type(`/${query}`);
    await this.page.keyboard.press("Enter");
  }

  /**
   * Types a character at the end of the block whose text is `block` and
   * deletes it again, so the editor saves the page without changing it.
   */
  async resave(block: string) {
    await this.caretAtEnd(block);
    await this.page.keyboard.type("x");
    await this.page.keyboard.press("Backspace");
  }

  async file(path: string): Promise<string | undefined> {
    return (await this.files())[path];
  }

  async files(): Promise<FakeFiles> {
    return (await this.state()).files;
  }

  /** The workspace's file paths, sorted, without Aether's own `.aether/` folder. */
  async fileList(): Promise<string[]> {
    const paths = Object.keys(await this.files()).filter(
      (path) => !path.startsWith(".aether/"),
    );
    paths.sort();
    return paths;
  }

  /** The workspace's settings file, parsed (`{}` when there is none). */
  async settings(): Promise<Record<string, unknown>> {
    return JSON.parse((await this.file(SETTINGS)) ?? "{}");
  }

  /** Whether the window's bottom-left corner, under the sidebar, is drawn dark. */
  async isDark(): Promise<boolean> {
    return this.page.evaluate(() => {
      let el = document.elementFromPoint(1, window.innerHeight - 1);
      while (el) {
        const rgba = getComputedStyle(el)
          .backgroundColor.match(/[\d.]+/g)
          ?.map(Number);
        if (rgba && (rgba[3] ?? 1) > 0) {
          const [r, g, b] = rgba;
          return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
        }
        el = el.parentElement;
      }
      throw new Error("nothing paints a background under the window's corner");
    });
  }

  async screenshot(name: string) {
    const path = this.testInfo.outputPath(`${name}.png`);
    await this.page.screenshot({ path, fullPage: true });
    await this.testInfo.attach(name, { path, contentType: "image/png" });
  }

  /** Saves `<name>-light.png` and `<name>-dark.png`, under the system theme. */
  async screenshotThemes(name: string) {
    for (const scheme of ["light", "dark"] as const) {
      await this.page.emulateMedia({ colorScheme: scheme });
      // The app applies the theme a render later, then colors transition
      await expect(this.page.locator("html")).toHaveClass(
        scheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/,
      );
      await expect
        .poll(() => this.page.evaluate(() => document.getAnimations().length))
        .toBe(0);
      await this.screenshot(`${name}-${scheme}`);
    }
    await this.page.emulateMedia({ colorScheme: "light" });
  }

  async unhandledCommands(): Promise<string[]> {
    return this.booted ? (await this.state()).unhandled : [];
  }

  private state(): Promise<FakeState> {
    return this.page.evaluate(() => {
      const fake = window.aetherFake;
      if (!fake) throw new Error("Fake backend missing: call app.seed() first");
      return {
        files: fake.files,
        calls: fake.calls,
        unhandled: fake.unhandled,
      };
    });
  }
}

export const test = base.extend<{ app: AetherApp }>({
  app: async ({ page }, use, testInfo) => {
    const app = new AetherApp(page, testInfo);
    // The phone's update check stays off the network; a spec that needs a
    // release routes the URL itself, which takes precedence.
    await page.route("https://api.github.com/**", (route) => route.abort());
    await use(app);
    expect(
      await app.unhandledCommands(),
      "commands missing from tests/e2e/fake-backend.ts",
    ).toEqual([]);
  },
});

export { expect };
