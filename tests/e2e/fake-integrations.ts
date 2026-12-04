import type { AiProvider } from "../../src/services/ai";
import type { CliStatus, SkillStatus } from "../../src/services/cli";

type Handler = (args: Record<string, unknown>) => unknown;

export interface FakeIntegrationsSeed {
  cli?: boolean;
  skill?: SkillStatus;
  aiClis?: AiProvider[];
  aiOutput?: string;
}

declare global {
  interface Window {
    aetherFakeIntegrations?: FakeIntegrationsSeed;
  }
}

const CLI_PATH = "/opt/homebrew/bin/aether";

export function integrationsHandlers(): Record<string, Handler> {
  let cli = window.aetherFakeIntegrations?.cli ?? false;
  let skill = window.aetherFakeIntegrations?.skill ?? "not_installed";
  const aiClis = new Set(window.aetherFakeIntegrations?.aiClis);

  return {
    get_cli_status: (): CliStatus => ({
      installed: cli,
      path: cli ? CLI_PATH : null,
    }),
    install_cli: () => {
      cli = true;
      return CLI_PATH;
    },
    uninstall_cli: () => {
      cli = false;
      return null;
    },
    get_skill_status: (): SkillStatus => skill,
    install_skill: () => {
      skill = "installed";
      return null;
    },
    ai_check_claude_cli: () => aiClis.has("claude"),
    ai_check_codex_cli: () => aiClis.has("codex"),
    ai_check_opencode_cli: () => aiClis.has("opencode"),
    ai_check_ollama_cli: () => aiClis.has("ollama"),
    ai_execute_claude: () => ({
      success: true,
      output: window.aetherFakeIntegrations?.aiOutput ?? "",
      error: null,
    }),
  };
}
