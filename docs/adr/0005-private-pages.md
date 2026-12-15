# Private pages

Private page plaintext never leaves the device. These decisions keep it out of git, CLI replies, errors, and exports, and fix the order of steps that encrypt and decrypt the vault.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `spikes/git2-sync/tests/ops.rs`

- `git add -A` keeps staging a tracked file even after it matches an exclude pattern, so vault::commit relies on after_stage to run vault::untrack and remove newly private files from the index after staging, before the commit.

## `src-tauri/src/agent_git.rs`

- agent_git::Status reports git state for the CLI with private files left out of changed_pages and other_changes and only counted in private_changes, so `aether status` never names a private page.
- agent_git::status skips private paths from git's changed list because vault::pending_count counts private changes separately; counting them again would double count or name them.
- agent_git::answer refuses a request for a workspace other than the one open in the app before saying anything about the open one, and its reply never names anything private.
- agent_git::answer reads vault::private_names before and after running the request and redacts against both, because a pull can change which pages are private.
- agent_git::names_private treats a message as naming a private page when the private names could not be read, so redaction fails closed.
- agent_git git_quoted renders a private name the way git prints paths with non-ASCII bytes (quoted, bytes in octal) so redaction also catches private names inside git's own error text.
- agent_git conflicts counts a conflicted path as private when the merge marks it private or this device's private set hides it, including paths reached through a symlink, so agents are never shown it.

## `src-tauri/src/bin/aether-cli/cli.rs`

- The aether CLI (src-tauri/src/bin/aether-cli/cli.rs) treats private pages as nonexistent: they never appear in output, and any command that touches one fails with "path unavailable", naming nothing private.
- The CLI's Workspace::open refuses a folder inside another workspace, because private-page marks live at the workspace root (.git/aether-vault.json), so opening a subfolder as its own workspace would show its private pages.
- The CLI's Workspace::is_private treats a page reached through a symlink as private, because the link could lead to a private page in this or another workspace.
- The CLI's Workspace::forbids stops a new or renamed page from taking, or skipping past to the next free name, an id that is private under its own spelling or under the spelling a case-insensitive file system matches it to.
- The CLI's withhold_private redacts any error message naming a private page or file, since git errors from the vault can; it reads private names only after the command, which suffices because page commands refuse private pages beforehand.

## `src-tauri/src/commands/ai.rs`

- commands/ai.rs page_file refuses AI edits of private pages, because the AI tools send the page to a model and private text must never leave the device.

## `src-tauri/src/commands/files.rs`

- commands/files.rs write_file leaves the path out of its error, because the suggested file name is the page's title and the page may be private.

## `src-tauri/src/git.rs`

- git.rs merge_file writes git merge-file's input files to a temp folder inside the workspace's .git, never the system temp folder, so private plaintext stays inside the workspace.

## `src-tauri/src/git/libgit.rs`

- libgit.rs merge_file merges in memory so no text touches the disk, and its output matches `git merge-file -p` byte for byte, as spikes/git2-sync proves.

## `src-tauri/src/git/sync.rs`

- git/sync.rs status adds vault::pending_count to git's changed count, because private changes are excluded from git and would otherwise look like no changes.
- vault::pending_count fails when the vault state file cannot be read, instead of counting 0: removing a workspace trusts that count before deleting it, and 0 let a damaged state delete uncommitted private edits.
- git/sync.rs commit runs settings::resplit_private before vault::commit, so private pages are encrypted and their pins and ranks are kept out of the committed settings file, whatever changed the marks since the last commit.
- git/sync.rs pull refuses while private changes are uncommitted, decrypts what the pull brought, and stops a merge that gave two blobs the same private path before its commit, reporting it as a conflict.
- git/sync.rs pull runs vault::sync_plaintext before the merge commit, so the commit sees the plaintext and the marks the pull brought.
- git/sync.rs pull unstashes private pages from .git/aether-stash whenever the stashed pull fails, because otherwise they would stay in the stash and vanish from the workspace.
- git/sync.rs finish_merge commits the resolved merge before bringing plaintext up to date, unlike pull, because the resolutions are already on disk and in their blobs.

## `src-tauri/src/pages.rs`

- `pages::Forbidden` lists names a new or renamed page may neither take nor pass over on its way to a free name. The CLI hides private pages, and if it stepped past a forbidden name to `-1`, the numbering would reveal that a private page holds that name, so `free_id` returns `PageError::Unavailable` instead.
- `pages::duplicate` marks the copy of a private page private, unless the copy already sits inside a private page, which makes it private through its parent.
- If marking the copy private fails, `pages::duplicate` deletes the copy and returns the error, because an unmarked copy of a private page would put its plaintext into the next commit.
- `pages::after_moves` runs `relink::relink_pages` before `vault::follow_moves`, because the vault finds a private page's assets through its links, which must already point at the new locations.
- `pages::set_private` writes a file for a bare page before marking it private, so the git exclude block can list that file, then calls `settings::resplit_private` so pins and sidebar ranks of private pages move between the committed settings file and device-only files.

## `src-tauri/src/pages/archive.rs`

- Deleted private pages wait in `.git/aether-archive/`, because git never commits what is inside `.git`, not even with `git add -f`, and the plaintext stays in the workspace, where it was before. An exclude rule on a folder outside `.git` could be bypassed. Private pages need git, so the archive in `.aether/archive/` never holds them.
- `archive::restore` marks private pages before it moves their files back, so no commit can see them in plaintext, and again after, because their assets are found through the links in those files. If the second mark fails, the files go back to the archive. A page that was private through its parent gets its own mark when that parent is public by now.
- `pages::delete` calls `vault::hold_assets` before it moves the page. An attachment added since the last commit is private only through the link in that page, so without the hold the next commit would store it in plaintext while the page waits in the archive. The hold is `heldAssets` in `.git/aether-vault.json`, and ends when a commit encrypts the attachment or a public page uses it. It cannot be an entry in `files`, because `vault::sync_plaintext` drops entries that have no blob each time a workspace opens.

## `src-tauri/src/paths.rs`

- `paths::spelled_as_on_disk` requires each existing part of a relative path to be spelled exactly as its entry on disk, because a case-insensitive file system, `//`, or `.` would otherwise reach a private page by another name and slip past its private mark.

## `src-tauri/src/search.rs`

- `search::SearchIndex` keeps its Tantivy index in memory (`Index::create_in_ram`) and rebuilds it whenever a workspace opens, because the index holds private pages' plaintext and must never be written to disk.

## Device data in the app data folder

- The page list cache (`page-cache.json`) and the search history (`search-history.json`) hold private pages' ids and titles, and the cache their preview lines. They live in the app data folder, under `workspaces/<hash of the workspace path>/`, never in the workspace, so git, exports, and the CLI never see them. Leaving private pages out would make the sidebar list them slowly and the command menu forget them, and a file already readable on this device as plaintext gains nothing from being hidden from Aether's own cache. This narrows the rule "private plaintext never leaves the device" to what it protects: nothing private leaves the device or enters the workspace's committed files. A new file of this kind goes in the same folder and needs a test that it stays out of the workspace.

## `src-tauri/src/pages/backlinks.rs`

- `backlinks` lists private pages with their linking lines, because only the app calls it, on the device that can already read them. The index stays in memory and is never written to disk. The CLI has no backlinks command; one would have to leave private pages out, with a test that proves it.

## `src-tauri/src/pages/versions.rs`

- Older versions of private pages are decrypted in memory and returned to the window. Nothing is cached or written, inside the workspace or out. Only the app calls it; the CLI has no history command, and one would have to leave private pages out, with a test that proves it.

## `src-tauri/src/created.rs`

- `.aether/created.tsv` is committed, so created times of private pages go to `.git/aether-created.tsv`, split on save and re-split before each commit like pins (`created::resplit_private`). The same holds for `pinnedAt`, whose private entries go to `.git/aether-pinned-at.json`.

## `src-tauri/src/settings.rs`

- Workspace settings live in `.aether/settings.json`, which git commits with the pages, but pins of private pages are kept in `.git/aether-pins.json` and their sidebar ranks in `.git/aether-page-order.json`, so private page ids never reach git; `settings::load` merges them back. The file on disk is the truth: the app keeps an in-memory copy only so the file watcher can tell when another program or a page operation changed it.
- Pins of private pages are stored on this device only, in `.git/aether-pins.json` (`settings::private_pins_path`), a file of their own so saving pins never races with saving private-page marks.

## `src-tauri/src/vault.rs`

- In src-tauri/src/vault.rs, private page plaintext stays on disk but is excluded from git through a block in `.git/info/exclude`; only encrypted blobs in `.aether/vault/` are committed. Device-local state (the marks and a per-file cache) lives in `.git/aether-vault.json`, which git never commits.
- vault::hook writes a pre-commit shell hook that refuses a terminal commit whose index holds a private file. It runs at the top of the work tree, where `git ls-files` lists the whole index, and matches only the patterns from Aether's exclude block, so a `.gitignore` negation cannot hide a staged private file.
- vault::DAMAGED tells the user a blob was damaged or changed outside Aether because the key is checked against the vault's key-check blob first; with a verified key, a blob fails to open only when its bytes or its name (the AEAD associated data) changed.
- Implementations of vault::KeyStore must treat delete of a missing entry as success, so forgetting a key is idempotent across the desktop key file store and the Android store.
- vault::seal encrypts with XChaCha20-Poly1305 under a random nonce, binds the ciphertext to the blob's name as associated data, and stores `nonce || ciphertext`. Binding the name stops a blob from being swapped to another path undetected.
- vault::relative converts paths lossily, unlike paths::rel_path, so a private file whose name is not valid UTF-8 still counts as private and makes the commit fail, instead of being skipped and left tracked.
- vault::blob_name gives each blob the name `files/<id>` or `roots/<id>`, and that same string is the associated data passed to seal and open, so a blob only opens under its own name.
- In vault::Local, stored in `.git/aether-vault.json`, `roots` and `files` record root blobs and private files as of the last commit or sync. Comparing against this snapshot is how the vault tells local edits from incoming blob changes.
- vault::Local.files maps each private file's plaintext path to its blob id and hashes as of the last commit or sync, so the vault can detect local edits since then.
- vault::CachedFile keeps a hash of the encrypted blob as well as of the plaintext, so sync_plaintext can notice a blob that a pull changed without decrypting every blob.
- vault::state_file is `.git/aether-vault.json`, inside `.git` so it is never committed. Its presence marks a folder as a workspace with private pages, and the CLI (Workspace::open in bin/aether-cli/cli.rs) uses that to refuse a folder nested inside one.
- vault::PrivateSet defines what is private: marked pages, every file under their sub-page folders, and assets that only private pages use.
- vault::PrivateSet tracks public pages that link to a private file (linked_from_public), because such a link would expose the private file's path to anyone who reads the public page.
- PrivateSet::hides treats any path reached through a symlink as private, because a symlink could lead to a private page in this workspace or another one.
- Zip export leaves out every path PrivateSet::hides, so a symlink to a private page never carries its text into an export, even one that includes private pages, since the link can lead outside the workspace.
- PrivateSet::files walks every file under a private page's folder, hidden folders included, because the whole sub-page folder is private, not just the pages the sidebar shows.
- vault::page_files, unlike paths::page_files, includes symlinked pages when collecting links and titles, so whatever a symlinked private page links to stays private.
- In vault::private_set, an asset that has been encrypted stays private until a public page uses it, so it does not drop out of the private set just because no private page links it right now.
- vault::private_set records both the displayed title and the raw heading of each private page, lowercased, because older pages and other apps write wikilinks by shown title while people may type the heading as written, and either must count as a link to a private page.
- vault::install_hook writes Aether's hook as both pre-commit and pre-merge-commit, leaves any existing hook that lacks Aether's marker alone, and installs nothing when `core.hooksPath` is set, since git would then ignore `.git/hooks`.
- vault::install_hook installs the refusal hook as pre-merge-commit too, because a terminal `git merge` that commits runs pre-merge-commit and not pre-commit.
- vault::save_and_exclude untracks private files after writing the exclude block, because git still stages excluded files it already tracks. During a merge it skips this so the conflicts stay for the editor; vault::commit_merge untracks them when the merge is committed.
- vault::page_saved rewrites the exclude block when a private page that uses assets is saved, so an asset it just started using is excluded at once and cannot slip into a commit made from the terminal.
- vault::untrack runs `git rm --cached` on private files git still tracks, such as a page that was public before it was marked, or one a `.gitignore` negation let `git add` stage.
- vault::before_commit re-encrypts only changed private files, so unchanged files keep their blobs byte for byte and do not churn git history. It returns the private set for refuse_staged and the file list for untrack, which is empty when this device has no key.
- vault::refuse_staged repeats the pre-commit hook's check in Rust, refusing a commit whose index holds any private file, because libgit2 (used on Android) runs no hooks.
- vault::private_names collects every private page id and file path this device knows, marks and cached files included, so agent_git can keep them out of messages sent to agents.
- vault::unstash_all restores every stashed private file after a pull that failed before sync_plaintext ran. This is safe because their paths are still in the exclude block, so git cannot pick them up.
- vault::sync_plaintext brings private plaintext and marks up to date with the committed blobs after a pull, when a workspace opens, and when a key is entered, while keeping local edits made since the last commit.
- In vault::sync_plaintext, blobs this device already knows are processed before new ones, so a known blob keeps its path when a new blob claims the same path.
- vault::sync_plaintext opens every changed blob before writing any plaintext, so a damaged blob aborts before any plaintext lands on disk without its git exclusion.
- vault::sync_plaintext writes the exclude block before writing or unstashing any plaintext, so a failure part way never leaves private plaintext that git could stage.
- vault::sync_plaintext re-marks any page that has a file blob but lost its mark, because a merge can drop a page's mark while keeping its file blob, and the page must stay private.
- vault::prune_marks keeps a mark whose page file is gone as long as its folder exists, because a bare page is its folder and its sub-pages must stay private without the page file.

## `src-tauri/src/key_store/file.rs`

- On desktop the vault key lives in src-tauri/src/key_store/file.rs's FileKeyStore: one file per vault id in the app's data folder, readable only by the user, instead of the OS keychain. Private pages are already plaintext on that disk, so the keychain guarded little more, and macOS asked for the login password on every read after each app update.
- FileKeyStore::path accepts only ids made of ASCII letters, digits and dashes (hex vault ids or `git-token`), because the vault id is read from the committed `.aether/vault.json` and anyone with push access could otherwise point it at a path outside the key folder.
- FileKeyStore::set writes the key to a temporary file with mode 0600, syncs it, then renames it over the key file, so a crash never leaves half a key and lock the user out of their private pages.
- The key_store::file test an_id_that_is_not_a_plain_name_is_refused_and_writes_nothing exists because `.aether/vault.json` is committed, so its vault id may come from anyone with push access and must never name a path outside the key folder.

## `src-tauri/src/vault_tests.rs`

- Without the vault key, a sync's pull commits its merge with no private-page step, so the only thing that keeps a staged private page out of the merge commit is git's refusal to merge into a dirty index. The test a_sync_never_merges_a_staged_private_page_into_its_commit in src-tauri/src/vault_tests.rs guards this.
- libgit2 runs no git hooks, so on Android Aether's pre-commit hook never fires. vault::refuse_staged, called by the app's own commit, is the only check that keeps a force-added private page from being committed and pushed.

## `src-tauri/tests/cli.rs`

- The CLI test helper mark_private writes `.git/aether-vault.json` by hand instead of calling vault code, on purpose: marks persist across app versions, so a change to that format needs a migration and should break this test. The CLI reads only the marks, so no key is needed.
- When a CLI create would collide with a private page, it fails with "path unavailable" rather than picking the next free suffix, because answering with Dup-2 would reveal that a private Dup-1 exists.
- A CLI move that would land a page next to a private page of the same name (for example Other/Hidden into Public when Public/Hidden is private) fails with "path unavailable", so the move neither reveals nor collides with the private page.

## `src/components/actions/useAppActions.tsx`

- useAppActions hides the AI edit actions for a private page (aiEditable), because AI tools send the page text to a model and private plaintext must never leave the device.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, exportZip opens ExportZipDialog when the page is private or contains private sub-pages, so the user explicitly opts in before any private plaintext is exported. Other pages export directly without private content.

## `src/components/vault/ExportZipDialog.tsx`

- ExportZipDialog shows `privateWarning` instead of the include-private checkbox when given, and then exports with private pages included; without it, private pages are excluded unless the user checks the box.
- ExportZipDialog asks whether a zip export should include private pages, with the option off by default, so private plaintext leaves the device only when the user opts in.

## `src/components/vault/KeyDialogs.tsx`

- GenerateKeyDialog ignores outside clicks and Escape once the vault key is generated, so only Done closes it and the user cannot dismiss the key before saving it.

## `src/context/VaultContext.tsx`

- In src/context/VaultContext.tsx, `privateRoots` holds only the page ids marked private; their sub-pages are private through the mark, not marked themselves, so privacy checks must test whether an id is inside a root.
- In src/context/VaultContext.tsx, `isPrivate` checks whether an id is inside a private root rather than looking it up in `privateIds`, so a page just created under a private page counts as private before the next vault status arrives, and is never treated as public in the meantime.
- In src/context/VaultContext.tsx, `VaultProvider` refetches the vault status whenever the page list or git status changes, because decrypting after a sync writes pages and a sync can bring encrypted vault blobs without any page change.

## `src/services/export.ts`

- `exportPageZip` in src/services/export.ts writes a page, its sub-pages, and the `assets/` files they use into one zip; private pages are left out unless the user opts in with `includePrivate`, because private plaintext must never leave the device without consent.
- `exportWorkspaceZip` in src/services/export.ts zips the whole workspace with its assets but leaves private pages out unless `includePrivate` is set, so an export never carries private plaintext the user did not opt into.

## `src/services/git.ts`

- `gitSync` in src/services/git.ts pulls, including private pages (which travel encrypted through the vault and are decrypted after the pull), then pushes only if the branch is ahead.
- `resolveConflict` in src/services/git.ts writes and stages one file's resolution; for a private page the backend (`merge::resolve`) encrypts the content into its vault blob and stages the blob, so resolved plaintext never reaches git.

## `tests/e2e/fake-vault.ts`

- A vault key is aether-key- plus 43 characters of unpadded URL-safe base64 for 32 bytes. 43 characters hold 258 bits, so the last character's 2 spare bits must be zero, and the decoder Key::parse uses rejects keys where they are not. isKeyText in tests/e2e/fake-vault.ts encodes this as the final character class.
- vault::status in src-tauri/src/vault.rs reports, for a device without the key, only that a vault exists and how many encrypted files it cannot read. It returns no private marks or page ids, so a locked device does not learn which pages are private. The fake status in tests/e2e/fake-vault.ts copies this.
