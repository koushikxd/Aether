import { invoke } from "@tauri-apps/api/core";
import type { CliStatus } from "../types/generated/CliStatus";
import type { SkillStatus } from "../types/generated/SkillStatus";

export type { CliStatus, SkillStatus };

export async function getCliStatus(): Promise<CliStatus> {
  return invoke("get_cli_status");
}

export async function installCli(): Promise<string> {
  return invoke("install_cli");
}

export async function uninstallCli(): Promise<void> {
  return invoke("uninstall_cli");
}

export async function getSkillStatus(): Promise<SkillStatus> {
  return invoke("get_skill_status");
}

export async function installSkill(): Promise<void> {
  return invoke("install_skill");
}
