#[cfg(desktop)]
mod cli;

#[cfg(desktop)]
fn main() -> std::process::ExitCode {
    cli::main()
}

#[cfg(mobile)]
fn main() {}
