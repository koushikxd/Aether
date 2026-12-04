# Untrusted input

Input from outside the app (zip entries, attachments, SVG, branch names, CLI request ids) is checked before it reaches the file system, the OS, or git.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/agent_git.rs`

- agent_git is_id accepts only 32 hex characters, the shape vault::new_id produces, so a request id passed on the app's command line can never name a file outside the mailbox.

## `src-tauri/src/commands/assets.rs`

- commands/assets.rs EXECUTABLE_EXTENSIONS lists file types the OS runs, or that point it at something to run, and openable_asset refuses them, so clicking an attachment never executes code.

## `src-tauri/src/export.rs`

- export.rs safe_entry_path refuses any zip entry whose name enclosed_name had to change (absolute, or climbing out with ..) rather than writing it somewhere unexpected.

## `src-tauri/src/git.rs`

- git.rs push_with_upstream refuses branch names outside [A-Za-z0-9/_.-] so a branch name passed to `git push -u origin` can never be read as a refspec or option.

## `src/components/editor/SvgRenderer.tsx`

- In src/components/editor/SvgRenderer.tsx, SvgRenderer shows SVG code only as an `<img>` source, where the SVG cannot run scripts or fetch external resources. The markup must never be inserted into the DOM directly, since a page's SVG block could come from any file in the workspace.
