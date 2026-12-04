import { invoke } from "@tauri-apps/api/core";

export interface VaultStatus {
  hasVault: boolean;
  unlocked: boolean;
  lockedCount: number;
  privateRoots: string[];
  privatePageIds: string[];
}

export function getVaultStatus(): Promise<VaultStatus> {
  return invoke("vault_status");
}

export function generateVaultKey(): Promise<string> {
  return invoke("vault_generate_key");
}

export function enterVaultKey(key: string): Promise<VaultStatus> {
  return invoke("vault_enter_key", { key });
}

export function showVaultKey(): Promise<string> {
  return invoke("vault_show_key");
}

export function setPagesPrivate(
  ids: string[],
  isPrivate: boolean,
): Promise<VaultStatus> {
  return invoke("vault_set_private", { ids, isPrivate });
}
