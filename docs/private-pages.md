# Private pages

Private pages let a workspace sync through git while some pages stay unreadable to anyone without the key. On disk a private page stays plaintext markdown. Git never sees it: each commit from Aether encrypts private files into `.aether/vault/`, and only the encrypted copies are committed and pushed.

## Behavior

- Right-click a page and choose "Make private". On a phone, open the page, tap the three dots, and choose "Make private". Its sub-pages, and assets used only by private pages, become private too. A lock icon marks private rows.
- The first time, Aether asks the user to generate a key. Without it, private pages cannot be opened on another device or recovered.
- On another device the pages show as locked ("Private pages locked") until the key is entered. Then they are decrypted into place and stay in sync on every pull.
- Settings, Private Pages: generate, show, or enter the key.
- "Make public" asks for confirmation, because the next commit stores the page and its sub-pages without encryption, the next sync sends them to the remote, and git history keeps that copy. A sub-page of a private page cannot be made public on its own.
- Page history shows the older versions of a private page, decrypted in memory, when this device has the key. It includes the versions from before the page was made private, or public again. If a private page is renamed and mostly rewritten before the next commit, the versions from before that are not found.
- A deleted private page waits in the archive in plaintext, as it did in the workspace, under `.git/aether-archive/`, where git cannot commit it. Its title shows in Settings, Archive. It comes back private, from `Cmd+Z` or the archive, even if its parent page was made public in between (`archive::restore`). Attachments it added since the last commit stay private too (`vault::hold_assets`).
- Duplicating a private page makes a private copy. A copy inside a private page is private already; a copy of a marked page gets its own mark (`pages::duplicate`). If the mark fails, the copy is deleted rather than left public.
- A commit is refused while a public page links to a private page, since the link would expose its path. A `[[wikilink]]` counts when it matches a private page's first heading as written or its shown title, ignoring case.
- A sync is refused while private changes are uncommitted.
- Pins of private pages stay on the device, out of the committed settings file. So do their created times and pin dates.
- The page list cache and the command menu's history include private pages, and live in the app data folder, outside the workspace (ADR 0005).
- Aether installs git hooks that refuse a terminal commit holding a private file in plaintext.
- Exports leave private pages out unless the user opts in (see [export-import.md](export-import.md)). The CLI cannot see them at all (see [cli.md](cli.md)).
- AI editing refuses private pages, since every AI tool sends the page to a model. The command menu hides "Edit with AI" on them, and `commands/ai.rs` refuses any path in the private set, a symlink to one included, with "AI can't edit private pages: their text never leaves this device."
- That refusal covers only the page being edited. Claude, Codex, and OpenCode run with full file access, so while editing a public page they can still read a private page on disk and send it to their model, for example when the prompt asks for its contents. Ollama runs locally unless `OLLAMA_HOST` points elsewhere.

## Implementation

Logic is in `src-tauri/src/vault.rs`, state and dialogs in `src/context/VaultContext.tsx` and `src/components/vault/`. Commit and pull run the vault's steps through `git::sync`: see [git-sync.md](git-sync.md). Every vault file on disk is listed in [architecture.md](architecture.md#data-on-disk).

- **Key**: 32 random bytes, shown as `aether-key-<base64url>`. On desktop, `key_store/file.rs` keeps it in a file named by the vault id in the app's local data folder (`~/Library/Application Support/com.aether.app/vault-keys/` on macOS), mode 0600 in a 0700 folder on macOS and Linux. An id other than letters, digits, and `-` is refused, since `vault.json` is committed. Not the OS keychain: private pages are plaintext on disk already, so it protected little more, and with an ad-hoc signed app macOS asked for the login password on every read after each update. Keys from versions that used the keychain are not migrated: the user enters the key once. Tests use an in-memory store (`cfg(test)`). On Android, `key_store/android.rs` keeps it in SharedPreferences encrypted with an Android Keystore key, out of backups (see [android.md](android.md)). `vault.json` holds a key check, so a wrong key is rejected.
- **Encryption**: XChaCha20-Poly1305. A blob is `nonce || ciphertext`, with its name (`files/<id>` or `roots/<id>`) as associated data, so blobs cannot be swapped. A file blob holds `path NUL content`. A root blob holds the marked page id. Unchanged files keep their blob bytes, so git sees no change.
- **Private set**: each marked page, everything under its sub-page folder, and assets used only by private pages. Once encrypted, an asset stays private until a public page uses it. `vault::current_private_set` reads it from `.git/aether-vault.json` and needs no key.
- **Exclusion**: `write_exclude` writes the private set as anchored patterns into the Aether block of `.git/info/exclude` and installs the hooks. Marking also runs `git rm --cached` on private files git still tracks.
- **Hooks**: `pre-commit` and `pre-merge-commit`, marked `# aether-private-pages`, run `git ls-files --cached --ignored` with only the Aether block's patterns and refuse the commit if anything matches. Aether never overwrites a hook that is not its own, and skips the install when `core.hooksPath` is set. `--no-verify` bypasses them. libgit2 runs no hooks, so the app's own commits make the same check in Rust (`vault::refuse_staged`) on every platform.
- **Opening a workspace** runs `vault::decrypt`, which calls `sync_plaintext` when this device has the key.
- **Page history**: `pages::versions` finds the page's blob in each commit by the id that names it, and opens it with `vault::open_file_blob`. The plaintext goes to the window and nowhere else: `versions_of_a_private_page_are_decrypted_and_written_nowhere` in `vault_tests.rs` searches the workspace for it.
- **Saves and moves**: `vault::follow_moves` updates marks after a rename or move, `vault::page_saved` refreshes the exclude block when a private page starts using a new asset, and deletes call `vault::prune_marks`. A mark stays while its page file or its folder exists, so a bare private page (sub-pages, no page file) keeps its sub-pages private through any delete.
- **Pins and sidebar order**: `settings.rs` owns `.git/aether-pins.json` and `.git/aether-page-order.json`. `settings::save` splits pins and sidebar ranks by `vault::private_pages` (marks only, no key), `settings::load` merges them back. `pages::set_private` re-splits right after marking, and `git::sync::commit` re-splits before every commit (`settings::resplit_private`), so a mark changed by a pull or a move never leaves a private page's name in the committed file. A damaged file of either makes settings changes refuse with a sentence naming the file, instead of writing over what it holds. Ranks of private pages stay on the device, so another device shows them first in their level until placed there.
- **Status**: `git::sync::status` (the `git_get_status` command) adds `vault::pending_count` (private edits, removals, and mark changes git cannot see) to `changedCount`. `vault_status` lists private page ids from `paths::scan`, bare pages included, so they match the sidebar. `VaultContext` refetches `privateIds` and `privateRoots` when the page list or git status changes.

## Rules for agents

- Never commit or merge from a terminal in a workspace with private pages, and never pass `--no-verify`: it would commit plaintext. Commit through the app.
- Leave the exclude block and the `.git/aether-*` files to Aether.
- Any new path that reads, lists, exports, or reports pages must leave out the private set, and needs a test that proves it.

## Tests

`src-tauri/src/vault_tests.rs` runs real git repos and clones in temp dirs with the in-memory key store. `tests/e2e/private-pages.spec.ts` drives the UI against `tests/e2e/fake-vault.ts`.
