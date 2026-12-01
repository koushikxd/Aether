//! The `aether` CLI. Desktop only: Android has no shell to run it from, and
//! the app modules it drives (the agent mailbox, the installer) are not built
//! there.

#[cfg(desktop)]
mod cli;

#[cfg(desktop)]
fn main() -> std::process::ExitCode {
    cli::main()
}

#[cfg(mobile)]
fn main() {}
