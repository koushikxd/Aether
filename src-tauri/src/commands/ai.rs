//! AI edits of a page through a local CLI (Claude, Codex, OpenCode, Ollama).

use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::Duration;
use tauri::State;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiExecutionResult {
    pub success: bool,
    pub output: String,
    pub error: Option<String>,
}

/// PATH with the folders that node version managers and native installers
/// put CLIs in, which an app started from the Dock does not get.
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

fn no_window_cmd(program: &str) -> std::process::Command {
    let cmd = std::process::Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = cmd;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        cmd
    }
    #[cfg(not(target_os = "windows"))]
    {
        cmd
    }
}

fn check_cli_exists(command_name: &str, path: &str) -> Result<bool, String> {
    let which_cmd = if cfg!(target_os = "windows") {
        "where"
    } else {
        "which"
    };

    let check_output = no_window_cmd(which_cmd)
        .arg(command_name)
        .env("PATH", path)
        .output()
        .map_err(|e| format!("Could not check whether {command_name} is installed: {e}."))?;

    Ok(check_output.status.success())
}

async fn cli_installed(command: &'static str, name: &str) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || check_cli_exists(command, &get_expanded_path()))
        .await
        .map_err(|e| format!("Could not check whether {name} is installed: {e}."))?
}

#[tauri::command]
pub(crate) async fn ai_check_claude_cli() -> Result<bool, String> {
    cli_installed("claude", "Claude").await
}

#[tauri::command]
pub(crate) async fn ai_check_codex_cli() -> Result<bool, String> {
    cli_installed("codex", "Codex").await
}

#[tauri::command]
pub(crate) async fn ai_check_opencode_cli() -> Result<bool, String> {
    cli_installed("opencode", "OpenCode").await
}

/// One run of an AI CLI: what to start and what to send it.
#[derive(Debug)]
struct CliRun {
    cli_name: &'static str,
    command: &'static str,
    args: Vec<String>,
    stdin_input: String,
    not_found_msg: &'static str,
    current_dir: Option<PathBuf>,
    extra_env: Vec<(&'static str, &'static str)>,
}

impl CliRun {
    fn new(cli_name: &'static str, command: &'static str, not_found_msg: &'static str) -> Self {
        Self {
            cli_name,
            command,
            args: Vec::new(),
            stdin_input: String::new(),
            not_found_msg,
            current_dir: None,
            extra_env: Vec::new(),
        }
    }
}

async fn execute_ai_cli(run: CliRun) -> Result<AiExecutionResult, String> {
    use std::process::Stdio;
    use tokio::io::AsyncWriteExt;

    let CliRun {
        cli_name,
        command,
        args,
        stdin_input,
        not_found_msg,
        current_dir,
        extra_env,
    } = run;
    let failed = |error: String| AiExecutionResult {
        success: false,
        output: String::new(),
        error: Some(error),
    };

    let (path, exists) = tauri::async_runtime::spawn_blocking(move || {
        let path = get_expanded_path();
        let exists = check_cli_exists(command, &path);
        (path, exists)
    })
    .await
    .map_err(|e| format!("Could not check whether {cli_name} is installed: {e}."))?;
    match exists {
        Ok(true) => {}
        Ok(false) => return Ok(failed(not_found_msg.to_string())),
        Err(e) => return Ok(failed(e)),
    }

    let mut cmd = tokio::process::Command::from(no_window_cmd(command));
    cmd.env("PATH", &path).envs(extra_env).args(&args);
    if let Some(dir) = &current_dir {
        cmd.current_dir(dir);
    }
    // Dropping the run on timeout kills the CLI.
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(e) => {
            return Ok(failed(format!(
                "Could not run {cli_name}: {e}. Check that it runs in a terminal, then try again."
            )))
        }
    };
    let Some(mut stdin) = child.stdin.take() else {
        return Ok(failed(format!(
            "Could not send the prompt to {cli_name}. Try again."
        )));
    };
    // The prompt goes in while stdout and stderr drain, so the CLI never
    // waits on a full pipe. Dropping stdin sends EOF.
    let write =
        tauri::async_runtime::spawn(async move { stdin.write_all(stdin_input.as_bytes()).await });
    let Ok(output) = tokio::time::timeout(Duration::from_secs(300), child.wait_with_output()).await
    else {
        return Ok(failed(format!(
            "{cli_name} took longer than 5 minutes, so Aether stopped it. Try a smaller edit."
        )));
    };
    let output = output.map_err(|e| {
        format!("Could not run {cli_name}: {e}. Check that it runs in a terminal, then try again.")
    })?;
    if let Ok(Err(e)) = write.await {
        return Ok(failed(format!(
            "Could not send the prompt to {cli_name}: {e}. Try again."
        )));
    }

    // Strip ANSI escape sequences from output (e.g. Ollama progress spinners)
    let ansi_re = regex::Regex::new(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\].*?\x07").unwrap();
    let clean = |bytes: &[u8]| {
        ansi_re
            .replace_all(&String::from_utf8_lossy(bytes), "")
            .into_owned()
    };
    let stdout = clean(&output.stdout);
    Ok(if output.status.success() {
        AiExecutionResult {
            success: true,
            output: stdout,
            error: None,
        }
    } else {
        AiExecutionResult {
            success: false,
            output: stdout,
            error: Some(clean(&output.stderr).trim().to_string()),
        }
    })
}

pub(crate) fn workspace_markdown_file(
    state: &AppState,
    file_path: &str,
) -> Result<(PathBuf, PathBuf), String> {
    let root = state.require_workspace()?;
    let path = PathBuf::from(file_path);
    if !crate::paths::is_markdown_extension(&path) {
        return Err("AI editing is only supported for markdown files".to_string());
    }
    let canonical = path.canonicalize().map_err(|_| {
        "Could not find this page's file. Save the page, then try again.".to_string()
    })?;
    let workspace_root = root
        .canonicalize()
        .map_err(|_| "Invalid workspace".to_string())?;
    let rel = crate::paths::rel_path(&workspace_root, &canonical)
        .ok_or_else(|| "File must be within workspace".to_string())?;
    // The AI tools send the page to a model, so private text would leave the device
    if crate::vault::private_pages(&workspace_root)?.hides(&workspace_root, &rel) {
        return Err(
            "AI can't edit private pages: their text never leaves this device.".to_string(),
        );
    }
    Ok((canonical, workspace_root))
}

fn claude_run(state: &AppState, file_path: &str, prompt: String) -> Result<CliRun, String> {
    let (canonical, _) = workspace_markdown_file(state, file_path)?;
    Ok(CliRun {
        args: vec![
            canonical.to_string_lossy().to_string(),
            "--dangerously-skip-permissions".to_string(),
            "--print".to_string(),
        ],
        stdin_input: prompt,
        ..CliRun::new(
            "Claude",
            "claude",
            "Claude CLI not found. Install it from https://claude.ai/code, then try again.",
        )
    })
}

#[tauri::command]
pub(crate) async fn ai_execute_claude(
    file_path: String,
    prompt: String,
    state: State<'_, AppState>,
) -> Result<AiExecutionResult, String> {
    execute_ai_cli(claude_run(&state, &file_path, prompt)?).await
}

fn codex_run(state: &AppState, file_path: &str, prompt: String) -> Result<CliRun, String> {
    let (canonical, _) = workspace_markdown_file(state, file_path)?;
    let file = canonical.to_string_lossy();
    Ok(CliRun {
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
        ..CliRun::new(
            "Codex",
            "codex",
            "Codex CLI not found. Install it from https://github.com/openai/codex, then try again.",
        )
    })
}

#[tauri::command]
pub(crate) async fn ai_execute_codex(
    file_path: String,
    prompt: String,
    state: State<'_, AppState>,
) -> Result<AiExecutionResult, String> {
    execute_ai_cli(codex_run(&state, &file_path, prompt)?).await
}

fn opencode_run(state: &AppState, file_path: &str, prompt: String) -> Result<CliRun, String> {
    let (canonical, workspace_root) = workspace_markdown_file(state, file_path)?;
    let run_prompt = format!(
        "Edit the attached markdown file in place.\n\
         Do not create, delete, rename, or modify any other files.\n\
         User instructions:\n\
         {prompt}"
    );
    Ok(CliRun {
        args: vec![
            "run".to_string(),
            "--file".to_string(),
            canonical.to_string_lossy().to_string(),
            "--".to_string(),
            run_prompt,
        ],
        current_dir: Some(workspace_root),
        extra_env: vec![(
            "OPENCODE_PERMISSION",
            r#"{"*":"allow","bash":"deny","task":"deny","webfetch":"deny","websearch":"deny","codesearch":"deny","skill":"deny","external_directory":"deny","doom_loop":"deny"}"#,
        )],
        ..CliRun::new(
            "OpenCode",
            "opencode",
            "OpenCode CLI not found. Install it from https://opencode.ai, then try again.",
        )
    })
}

#[tauri::command]
pub(crate) async fn ai_execute_opencode(
    file_path: String,
    prompt: String,
    state: State<'_, AppState>,
) -> Result<AiExecutionResult, String> {
    execute_ai_cli(opencode_run(&state, &file_path, prompt)?).await
}

#[tauri::command]
pub(crate) async fn ai_check_ollama_cli() -> Result<bool, String> {
    cli_installed("ollama", "Ollama").await
}

fn model_not_installed(model: &str) -> String {
    format!(
        "Model '{model}' is not installed. Run ollama pull {model} in a terminal, then try again."
    )
}

#[tauri::command]
pub(crate) async fn ai_execute_ollama(
    file_path: String,
    prompt: String,
    model: String,
    state: State<'_, AppState>,
) -> Result<AiExecutionResult, String> {
    let (canonical, _) = workspace_markdown_file(&state, &file_path)?;

    let file_content = tokio::fs::read_to_string(&canonical)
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

    let model_name = model.trim().to_string();

    if !model_name.contains("cloud") {
        let mn = model_name.clone();
        let available = tauri::async_runtime::spawn_blocking(move || {
            let path = get_expanded_path();
            let mut cmd = no_window_cmd("ollama");
            cmd.env("PATH", &path);
            cmd.args(["show", &mn]);
            cmd.stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null());
            match cmd.status() {
                Ok(status) => status.success(),
                Err(_) => false,
            }
        })
        .await
        .unwrap_or(false);

        if !available {
            return Ok(AiExecutionResult {
                success: false,
                output: String::new(),
                error: Some(model_not_installed(&model_name)),
            });
        }
    }

    let result = execute_ai_cli(CliRun {
        args: vec!["run".to_string(), model_name.clone()],
        stdin_input,
        ..CliRun::new(
            "Ollama",
            "ollama",
            "Ollama CLI not found. Install it from https://ollama.com, then try again.",
        )
    })
    .await?;

    if !result.success {
        if let Some(ref err) = result.error {
            let err_lower = err.to_lowercase();
            if err_lower.contains("file does not exist")
                || err_lower.contains("pull model manifest")
                || err_lower.contains("model not found")
                || err_lower.contains("model does not exist")
            {
                return Ok(AiExecutionResult {
                    success: false,
                    output: String::new(),
                    error: Some(model_not_installed(&model_name)),
                });
            }
            if err.contains("401") || err.contains("Unauthorized") {
                return Ok(AiExecutionResult {
                    success: false,
                    output: String::new(),
                    error: Some(
                        "Ollama needs you to sign in. Run ollama login in a terminal, then try again."
                            .to_string(),
                    ),
                });
            }
        }
    }

    if result.success {
        let edited_content = result.output.trim().to_string();
        if edited_content.is_empty() {
            return Ok(AiExecutionResult {
                success: false,
                output: String::new(),
                error: Some(
                    "Ollama returned nothing, so the page was not changed. Try again.".to_string(),
                ),
            });
        }
        tokio::fs::write(&canonical, edited_content.as_bytes())
            .await
            .map_err(|e| format!("Could not save Ollama's edit: {e}. Check that you can write to the workspace folder, then try again."))?;

        Ok(AiExecutionResult {
            success: true,
            output: "Page edited with Ollama.".to_string(),
            error: None,
        })
    } else {
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TestWorkspace;

    #[cfg(unix)]
    fn run_sh(script: &str) -> AiExecutionResult {
        let run = CliRun {
            args: vec!["-c".to_string(), script.to_string()],
            ..CliRun::new("Shell", "sh", "sh not found")
        };
        let limit = std::time::Duration::from_secs(20);
        tauri::async_runtime::block_on(async {
            tokio::time::timeout(limit, execute_ai_cli(run)).await
        })
        .expect("the CLI run finished")
        .expect("the CLI ran")
    }

    /// A pipe holds about 64 KB, so a CLI that fills stderr before it
    /// closes stdout waits on whoever reads only stdout first.
    #[cfg(unix)]
    #[test]
    fn a_cli_that_fills_stderr_before_stdout_still_finishes() {
        let result = run_sh("head -c 200000 /dev/zero >&2; printf done");

        assert!(result.success, "{:?}", result.error);
        assert_eq!(result.output, "done");
    }

    #[cfg(unix)]
    #[test]
    fn output_that_is_not_utf8_is_kept() {
        let result = run_sh(r"printf '\377ok'; printf '\377bad' >&2; exit 1");

        assert!(!result.success);
        assert_eq!(result.output, "\u{FFFD}ok");
        assert_eq!(result.error.as_deref(), Some("\u{FFFD}bad"));
    }

    #[test]
    fn every_ai_cli_edits_only_markdown_files_in_the_workspace() {
        let workspace = TestWorkspace::new();
        workspace.write("Page.md", "# Page\n");
        let outside = tempfile::TempDir::new().expect("temp dir");
        let elsewhere = outside.path().join("Elsewhere.md");
        std::fs::write(&elsewhere, "# Elsewhere\n").expect("write");
        let state = workspace.state();
        let inside = workspace.root().join("Page.md");
        let not_markdown = workspace.root().join("notes.txt");
        std::fs::write(&not_markdown, "text").expect("write");
        type Run = fn(&AppState, &str, String) -> Result<CliRun, String>;
        for run in [claude_run as Run, codex_run, opencode_run] {
            let path = |p: &std::path::Path| p.to_string_lossy().into_owned();
            assert!(run(&state, &path(&inside), "x".into()).is_ok());
            assert_eq!(
                run(&state, &path(&elsewhere), "x".into()).unwrap_err(),
                "File must be within workspace"
            );
            assert_eq!(
                run(&state, &path(&not_markdown), "x".into()).unwrap_err(),
                "AI editing is only supported for markdown files"
            );
        }
    }
}
