import type { AiProvider } from "../../src/services/ai";
import type { CliStatus, SkillStatus } from "../../src/services/cli";
import type { FakeContext } from "./fake-vault";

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

export function integrationsHandlers(
  context: FakeContext,
): Record<string, Handler> {
  let cli = window.aetherFakeIntegrations?.cli ?? false;
  let skill = window.aetherFakeIntegrations?.skill ?? "not_installed";
  const aiClis = new Set<unknown>(window.aetherFakeIntegrations?.aiClis);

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
    ai_check: (args) => aiClis.has(args.provider),
    ai_execute: (args) => {
      const file = `${String(args.pageId)}.md`;
      if (!(file in context.files)) {
        return Promise.reject(
          "Could not find this page's file. Save the page, then try again.",
        );
      }
      context.writeFile(file, `${context.files[file]}\nAdded by AI\n`);
      return window.aetherFakeIntegrations?.aiOutput ?? "";
    },
  };
}
