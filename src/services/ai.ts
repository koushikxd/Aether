import { invoke } from "@tauri-apps/api/core";

export const AI_PROVIDER_ORDER = [
  "claude",
  "codex",
  "opencode",
  "ollama",
] as const;
export type AiProvider = (typeof AI_PROVIDER_ORDER)[number];

export function checkAiCli(provider: AiProvider): Promise<boolean> {
  return invoke("ai_check", { provider });
}

export async function getAvailableAiProviders(): Promise<AiProvider[]> {
  const installed = await Promise.all(
    AI_PROVIDER_ORDER.map((provider) =>
      checkAiCli(provider).catch(() => false),
    ),
  );
  return AI_PROVIDER_ORDER.filter((_, index) => installed[index]);
}

export function runAiEdit(
  provider: AiProvider,
  pageId: string,
  prompt: string,
  model: string,
): Promise<string> {
  return invoke("ai_execute", { provider, pageId, prompt, model });
}
