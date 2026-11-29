import { invoke } from "@tauri-apps/api/core";

export type AiProvider = "claude" | "codex" | "opencode" | "ollama";
export const AI_PROVIDER_ORDER: ReadonlyArray<AiProvider> = [
  "claude",
  "codex",
  "opencode",
  "ollama",
];

export interface AiExecutionResult {
  success: boolean;
  output: string;
  error: string | null;
}

async function checkClaudeCli(): Promise<boolean> {
  return invoke("ai_check_claude_cli");
}

async function executeClaudeEdit(
  filePath: string,
  prompt: string,
): Promise<AiExecutionResult> {
  return invoke("ai_execute_claude", { filePath, prompt });
}

async function checkCodexCli(): Promise<boolean> {
  return invoke("ai_check_codex_cli");
}

async function executeCodexEdit(
  filePath: string,
  prompt: string,
): Promise<AiExecutionResult> {
  return invoke("ai_execute_codex", { filePath, prompt });
}

async function checkOpenCodeCli(): Promise<boolean> {
  return invoke("ai_check_opencode_cli");
}

async function executeOpenCodeEdit(
  filePath: string,
  prompt: string,
): Promise<AiExecutionResult> {
  return invoke("ai_execute_opencode", { filePath, prompt });
}

async function checkOllamaCli(): Promise<boolean> {
  return invoke("ai_check_ollama_cli");
}

const providerCheckers: Record<AiProvider, () => Promise<boolean>> = {
  claude: checkClaudeCli,
  codex: checkCodexCli,
  opencode: checkOpenCodeCli,
  ollama: checkOllamaCli,
};

export async function getAvailableAiProviders(): Promise<AiProvider[]> {
  const checks = await Promise.all(
    AI_PROVIDER_ORDER.map(async (provider) => {
      try {
        const installed = await checkAiCli(provider);
        return installed ? provider : null;
      } catch {
        return null;
      }
    }),
  );

  return checks.filter((provider): provider is AiProvider => provider !== null);
}

async function executeOllamaEdit(
  filePath: string,
  prompt: string,
  model: string,
): Promise<AiExecutionResult> {
  return invoke("ai_execute_ollama", { filePath, prompt, model });
}

/** Whether the provider's CLI is installed. */
export function checkAiCli(provider: AiProvider): Promise<boolean> {
  return providerCheckers[provider]();
}

const providerEditors: Record<
  AiProvider,
  (
    filePath: string,
    prompt: string,
    model: string,
  ) => Promise<AiExecutionResult>
> = {
  claude: executeClaudeEdit,
  codex: executeCodexEdit,
  opencode: executeOpenCodeEdit,
  ollama: executeOllamaEdit,
};

/** Runs an edit of the file with `provider`; `model` is read by Ollama only. */
export function executeAiEdit(
  provider: AiProvider,
  filePath: string,
  prompt: string,
  model: string,
): Promise<AiExecutionResult> {
  return providerEditors[provider](filePath, prompt, model);
}
