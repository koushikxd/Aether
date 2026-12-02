//! The CLI and agent skill installs. Desktop only: Android has no shell or
//! agents to install them for.

use crate::install;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CliStatus {
    pub installed: bool,
    pub path: Option<String>,
}

#[tauri::command]
pub(crate) fn get_cli_status() -> Result<CliStatus, String> {
    let target = install::cli_target()?;
    let installed = install::bundled_cli().is_ok_and(|cli| install::cli_installed(&target, &cli));
    Ok(CliStatus {
        installed,
        path: installed.then(|| target.to_string_lossy().into_owned()),
    })
}

#[tauri::command]
pub(crate) fn install_cli() -> Result<String, String> {
    let target = install::cli_target()?;
    install::install_cli(&target, &install::bundled_cli()?)?;
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
pub(crate) fn uninstall_cli() -> Result<(), String> {
    install::uninstall_cli(&install::cli_target()?)
}

#[tauri::command]
pub(crate) fn get_skill_status() -> Result<install::SkillStatus, String> {
    let home = dirs::home_dir().ok_or("Could not find the home folder.")?;
    Ok(install::skill_status(&home))
}

#[tauri::command]
pub(crate) fn install_skill() -> Result<(), String> {
    let home = dirs::home_dir().ok_or("Could not find the home folder.")?;
    install::install_skill(&home)
}
