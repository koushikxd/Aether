use crate::state::AppState;
use serde::Deserialize;
use std::path::PathBuf;
use std::time::Duration;
use tauri::State;

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Provider {
    Claude,
    Codex,
    OpenCode,
    Ollama,
}

impl Provider {
    fn name(self) -> &'static str {
        match self {
            Provider::Claude => "Claude",
            Provider::Codex => "Codex",
            Provider::OpenCode => "OpenCode",
            Provider::Ollama => "Ollama",
        }
    }

    fn command(self) -> &'static str {
        match self {
            Provider::Claude => "claude",
            Provider::Codex => "codex",
            Provider::OpenCode => "opencode",
            Provider::Ollama => "ollama",
        }
    }
}

fn get_expanded_path() -> String {
    let system_path = std::env::var("PATH").unwrap_or_default();
    let home = std::env::var("HOME").unwrap_or_else(|_| String::new());

    if home.is_empty() {
        return system_path;
    }

    let candidate_dirs = vec![
        format!("{home}/.nvm/versions/node"),
        format!("{home}/.fnm/node-versions"),
        format!("{home}/.local/share/mise/installs/node"),
    ];
    let static_dirs = vec![
        format!("{home}/.bun/bin"),
        format!("{home}/.volta/bin"),
        format!("{home}/.local/bin"),
        "/usr/local/bin".to_string(),
        "/opt/homebrew/bin".to_string(),
    ];

    let mut expanded = Vec::new();

    for dir in static_dirs {
        expanded.push(dir);
    }

    for base in &candidate_dirs {
        if let Ok(entries) = std::fs::read_dir(base) {
            for entry in entries.flatten() {
                let bin_path = entry.path().join("bin");
                if bin_path.exists() {
                    expanded.push(bin_path.to_string_lossy().to_string());
                }
            }
        }
    }

    expanded.push(system_path);
    expanded.join(":")
}

fn check_cli_exists(command_name: &str, path: &str) -> Result<bool, String> {
    let which_cmd = if cfg!(target_os = "windows") {
        "where"
    } else {
        "which"
    };

    let check_output = crate::process::command(which_cmd)
        .arg(command_name)
        .env("PATH", path)
        .output()
        .map_err(|e| format!("Could not check whether {command_name} is installed: {e}."))?;

    Ok(check_output.status.success())
}

#[tauri::command]
pub(crate) async fn ai_check(provider: Provider) -> Result<bool, String> {
    let name = provider.name();
    tauri::async_runtime::spawn_blocking(move || {
        check_cli_exists(provider.command(), &get_expanded_path())
    })
    .await
    .map_err(|e| format!("Could not check whether {name} is installed: {e}."))?
}

#[derive(Debug)]
struct CliRun {
    cli_name: &'static str,
    command: &'static str,
    args: Vec<String>,
    stdin_input: String,
    current_dir: Option<PathBuf>,
    extra_env: Vec<(&'static str, &'static str)>,
}

impl CliRun {
    fn new(provider: Provider) -> Self {
        Self {
            cli_name: provider.name(),
            command: provider.command(),
            args: Vec::new(),
            stdin_input: String::new(),
            current_dir: None,
            extra_env: Vec::new(),
        }
    }
}

async fn execute_ai_cli(run: CliRun) -> Result<String, String> {
    use std::process::Stdio;
    use tokio::io::AsyncWriteExt;

    let CliRun {
        cli_name,
        command,
        args,
        stdin_input,
        current_dir,
        extra_env,
    } = run;

    let (path, exists) = tauri::async_runtime::spawn_blocking(move || {
        let path = get_expanded_path();
        let exists = check_cli_exists(command, &path);
        (path, exists)
    })
    .await
    .map_err(|e| format!("Could not check whether {cli_name} is installed: {e}."))?;
    if !exists? {
        return Err(format!(
            "{cli_name} is not installed. Install it, then restart Aether."
        ));
    }

    let mut cmd = tokio::process::Command::from(crate::process::command(command));
    cmd.env("PATH", &path).envs(extra_env).args(&args);
    if let Some(dir) = &current_dir {
        cmd.current_dir(dir);
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = cmd.spawn().map_err(|e| {
        format!("Could not run {cli_name}: {e}. Check that it runs in a terminal, then try again.")
    })?;
    let Some(mut stdin) = child.stdin.take() else {
        return Err(format!(
            "Could not send the prompt to {cli_name}. Try again."
        ));
    };
    let write =
        tauri::async_runtime::spawn(async move { stdin.write_all(stdin_input.as_bytes()).await });
    let Ok(output) = tokio::time::timeout(Duration::from_secs(300), child.wait_with_output()).await
    else {
        return Err(format!(
            "{cli_name} took longer than 5 minutes, so Aether stopped it. Try a smaller edit."
        ));
    };
    let output = output.map_err(|e| {
        format!("Could not run {cli_name}: {e}. Check that it runs in a terminal, then try again.")
    })?;
    if let Ok(Err(e)) = write.await {
        return Err(format!(
            "Could not send the prompt to {cli_name}: {e}. Try again."
        ));
    }

    let ansi_re = regex::Regex::new(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\].*?\x07").unwrap();
    let clean = |bytes: &[u8]| {
        ansi_re
            .replace_all(&String::from_utf8_lossy(bytes), "")
            .into_owned()
    };
    if output.status.success() {
        return Ok(clean(&output.stdout));
    }
    let stderr = clean(&output.stderr).trim().to_string();
    Err(if stderr.is_empty() {
        format!("{cli_name} stopped without an error message. Run it in a terminal to check it works, then try again.")
    } else {
        stderr
    })
}

pub(crate) fn page_file(state: &AppState, id: &str) -> Result<(PathBuf, PathBuf), String> {
    let root = state.require_workspace()?;
    let path = crate::paths::abs_path_from_id(&root, id).map_err(|e| e.0)?;
    let canonical = path.canonicalize().map_err(|_| {
        "Could not find this page's file. Save the page, then try again.".to_string()
    })?;
    let workspace_root = root
        .canonicalize()
        .map_err(|_| "Invalid workspace".to_string())?;
    let rel = crate::paths::rel_path(&workspace_root, &canonical)
        .ok_or_else(|| "File must be within workspace".to_string())?;
    if crate::vault::private_pages(&workspace_root)?.hides(&workspace_root, &rel) {
        return Err(
            "AI can't edit private pages: their text never leaves this device.".to_string(),
        );
    }
    Ok((canonical, workspace_root))
}

fn cli_run(provider: Provider, file: &str, workspace: PathBuf, prompt: String) -> CliRun {
    let run = CliRun::new(provider);
    match provider {
        Provider::Claude => CliRun {
            args: vec![
                file.to_string(),
                "--dangerously-skip-permissions".to_string(),
                "--print".to_string(),
            ],
            stdin_input: prompt,
            ..run
        },
        Provider::Codex => CliRun {
            args: vec![
                "exec".to_string(),
                "--skip-git-repo-check".to_string(),
                "--dangerously-bypass-approvals-and-sandbox".to_string(),
                "-".to_string(),
            ],
            stdin_input: format!(
                "Edit only this markdown file: {file}\n\
                 Apply the user's instructions below directly to that file.\n\
                 Do not create, delete, rename, or modify any other files.\n\
                 User instructions:\n\
                 {prompt}"
            ),
            ..run
        },
        Provider::OpenCode => CliRun {
            args: vec![
                "run".to_string(),
                "--file".to_string(),
                file.to_string(),
                "--".to_string(),
                format!(
                    "Edit the attached markdown file in place.\n\
                     Do not create, delete, rename, or modify any other files.\n\
                     User instructions:\n\
                     {prompt}"
                ),
            ],
            current_dir: Some(workspace),
            extra_env: vec![(
                "OPENCODE_PERMISSION",
                r#"{"*":"allow","bash":"deny","task":"deny","webfetch":"deny","websearch":"deny","codesearch":"deny","skill":"deny","external_directory":"deny","doom_loop":"deny"}"#,
            )],
            ..run
        },
        Provider::Ollama => run,
    }
}

#[tauri::command]
pub(crate) async fn ai_execute(
    provider: Provider,
    page_id: String,
    prompt: String,
    model: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let (file, workspace) = page_file(&state, &page_id)?;
    if let Provider::Ollama = provider {
        return execute_ollama(&file, &prompt, model.trim()).await;
    }
    let path = file.to_string_lossy();
    execute_ai_cli(cli_run(provider, &path, workspace, prompt)).await
}

fn model_not_installed(model: &str) -> String {
    format!(
        "Model '{model}' is not installed. Run ollama pull {model} in a terminal, then try again."
    )
}

async fn execute_ollama(
    file: &std::path::Path,
    prompt: &str,
    model: &str,
) -> Result<String, String> {
    let file_content = tokio::fs::read_to_string(file)
        .await
        .map_err(|e| format!("Could not read the page: {e}. Try again."))?;

    let stdin_input = format!(
        "You are a markdown editor. Edit the markdown content below according to the user's instructions.\n\
         Return ONLY the complete edited markdown content.\n\
         Do NOT include any explanation, commentary, or code fences around the output.\n\
         Do NOT add ```markdown or ``` wrappers.\n\n\
         Current markdown content:\n{file_content}\n\n\
         User instructions:\n{prompt}"
    );

    if !model.contains("cloud") {
        let shown = model.to_string();
        let available = tauri::async_runtime::spawn_blocking(move || {
            crate::process::command("ollama")
                .env("PATH", get_expanded_path())
                .args(["show", &shown])
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status()
                .is_ok_and(|status| status.success())
        })
        .await
        .unwrap_or(false);
        if !available {
            return Err(model_not_installed(model));
        }
    }

    let edited = execute_ai_cli(CliRun {
        args: vec!["run".to_string(), model.to_string()],
        stdin_input,
        ..CliRun::new(Provider::Ollama)
    })
    .await
    .map_err(|error| {
        let lower = error.to_lowercase();
        if lower.contains("file does not exist")
            || lower.contains("pull model manifest")
            || lower.contains("model not found")
            || lower.contains("model does not exist")
        {
            model_not_installed(model)
        } else if error.contains("401") || error.contains("Unauthorized") {
            "Ollama needs you to sign in. Run ollama login in a terminal, then try again."
                .to_string()
        } else {
            error
        }
    })?;
    let edited = edited.trim();
    if edited.is_empty() {
        return Err("Ollama returned nothing, so the page was not changed. Try again.".to_string());
    }
    tokio::fs::write(file, edited.as_bytes())
        .await
        .map_err(|e| format!("Could not save Ollama's edit: {e}. Check that you can write to the workspace folder, then try again."))?;
    Ok("Page edited with Ollama.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TestWorkspace;

    #[cfg(unix)]
    fn run_sh(script: &str) -> Result<String, String> {
        let run = CliRun {
            cli_name: "Shell",
            command: "sh",
            args: vec!["-c".to_string(), script.to_string()],
            ..CliRun::new(Provider::Claude)
        };
        let limit = std::time::Duration::from_secs(20);
        tauri::async_runtime::block_on(async {
            tokio::time::timeout(limit, execute_ai_cli(run)).await
        })
        .expect("the CLI run finished")
    }

    #[cfg(unix)]
    #[test]
    fn a_cli_that_fills_stderr_before_stdout_still_finishes() {
        let result = run_sh("head -c 200000 /dev/zero >&2; printf done");

        assert_eq!(result, Ok("done".to_string()));
    }

    #[cfg(unix)]
    #[test]
    fn output_that_is_not_utf8_is_kept() {
        let ok = run_sh(r"printf '\377ok'");
        let failed = run_sh(r"printf '\377bad' >&2; exit 1");

        assert_eq!(ok, Ok("\u{FFFD}ok".to_string()));
        assert_eq!(failed, Err("\u{FFFD}bad".to_string()));
    }

    #[test]
    fn an_ai_edit_reaches_only_page_files_inside_the_workspace() {
        let workspace = TestWorkspace::new();
        workspace.write("Page.md", "# Page\n");
        let outside = tempfile::TempDir::new().expect("temp dir");
        std::fs::write(outside.path().join("Elsewhere.md"), "# Elsewhere\n").expect("write");
        #[cfg(unix)]
        std::os::unix::fs::symlink(
            outside.path().join("Elsewhere.md"),
            workspace.root().join("Out.md"),
        )
        .expect("symlink");
        let state = workspace.state();

        assert!(page_file(&state, "Page").is_ok());
        assert!(page_file(&state, "../Elsewhere").is_err());
        #[cfg(unix)]
        assert_eq!(
            page_file(&state, "Out").unwrap_err(),
            "File must be within workspace"
        );
    }
}
