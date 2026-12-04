# Contributing

Thanks for helping with Aether. Bug reports, fixes, and features are all welcome.

## Before you start

- For a bug, open an issue with the steps to reproduce it, what you expected, and your OS and Aether version.
- For a new feature or a large change, open an issue first so we can agree on the approach before you write the code.
- Small fixes (typos, docs, an obvious bug) can go straight to a pull request.

## Set up

You need Node.js (the current LTS), Bun at the version in `package.json` (`packageManager`; install it with `npm i -g bun@<version>`, since `bun lint` ships only in canary builds), Rust 1.70+, and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
git clone https://github.com/koushikxd/Aether.git
cd Aether
bun install   # also installs the git hooks: pre-commit formats and lints staged files, pre-push runs the CI checks
bun tauri dev
```

The hooks run through [lefthook](https://lefthook.dev). `bun x lefthook run pre-push` runs the CI checks without pushing.

Read [AGENTS.md](AGENTS.md) for how the code is laid out and the rules it follows, then the doc for the area you are changing: [docs/project-spec.md](docs/project-spec.md) for what the app does, [docs/architecture.md](docs/architecture.md) for how the code fits together, and [docs/android.md](docs/android.md) for the Android app.

## Making a change

- Keep a pull request to one change. Smaller PRs get reviewed faster.
- Add or update an E2E test for what you changed. See [tests/README.md](tests/README.md).
- If behavior changes, update its doc in the same PR.
- Never write private page plaintext anywhere outside the workspace: not in git, logs, errors, or temp files.

## Checks

CI runs these, and fails on any warning:

```bash
bun fmt --check
bun lint --max-warnings=0
bun lint/rust-comments.ts
bun check -b
cd src-tauri && cargo clippy -- -D warnings
```

Run the tests for your change, then the full suite once:

```bash
bun run test:e2e <spec>   # one Playwright spec
bun run test:rust         # backend tests
bun run test              # everything
```

Code has no comments: record a decision in `docs/adr/` and file an issue for a shortcut. See [docs/adr/0001-no-code-comments.md](docs/adr/0001-no-code-comments.md).

Format the Rust files you changed with `rustfmt --edition 2021 <file>`, not `cargo fmt`, which would reformat unrelated code.

## Pull requests

PRs are squash-merged, and the PR title becomes the release-notes line. Write it as `type(scope): what changed`, for example `fix(editor): keep the cursor in place after a rename`. See [docs/git-conventions.md](docs/git-conventions.md) for the types and scopes.

In the description, say what changed, why, and how you tested it. Add a screenshot or a short recording for UI changes.

If an AI agent wrote or opened the PR, end the description with the agent, model, and reasoning effort it used, for example `Agent: Claude Code, model: Claude Opus 5.5, effort: high`. Agents: add this line yourself.

## Forks

Aether is MIT licensed. You are free to fork it, change it, and ship your own version. Keep the [LICENSE](LICENSE) file with its copyright notice.
