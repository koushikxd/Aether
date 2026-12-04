# Code carries no comments

Comments drift from the code they describe, and a comment that explains a hack lets the hack stay. So the code has none: a decision that a reader could not recover from the code goes in an ADR here, and a known shortcut goes in a GitHub issue. `aether/no-comments` (`lint/no-comments.ts`, run by `bun lint`) bans comments in TypeScript, and `lint/rust-comments.ts` bans them in Rust. Lint directives (`oxlint-disable`, `@ts-expect-error`, `/// <reference`) are exempt because tools read them.

## Ratchet

The comments that remain are counted per file, in `oxlint-suppressions.json` for TypeScript and `lint/rust-comment-suppressions.json` for Rust. A file may never gain a comment. When one loses comments, the check fails until the count is lowered, so the counts only go down:

```bash
bun lint --prune-suppressions
bun lint/rust-comments.ts --prune
```

The linter's own message suggests `oxlint --suppress-all` for a new comment. Delete the comment instead. To start the counts over, run `bun lint --suppress-rule aether/no-comments`.

## What remains

- The clap `///` doc comments in `src-tauri/src/bin/aether-cli/cli.rs`: clap prints them as the CLI's `--help` text, so deleting them changes the CLI.
- The Lucide credit in `src/components/icons/index.tsx`: the icons are Lucide's SVG paths, which are ISC licensed. The credit stays with them until the full licence notice moves to a notices file.

## Scope

CSS, YAML, TOML, shell, and HTML comments are outside both checks.
