import { useEffect, useState, type ComponentType } from "react";
import { getAvailableAiProviders, type AiProvider } from "../../services/ai";
import { ClaudeIcon, CodexIcon, OllamaIcon, OpenCodeIcon } from "../icons";

interface AiProviderInfo {
  /** The product, as Settings and the command menu list it. */
  name: string;
  /** What runs the edit, as in "Claude is editing your page...". */
  agent: string;
  cliName: string;
  installUrl: string;
  Icon: ComponentType<{ className?: string }>;
  /** The icon's motion while the edit runs. */
  busyClass: string;
}

export const AI_PROVIDERS: Record<AiProvider, AiProviderInfo> = {
  claude: {
    name: "Claude Code",
    agent: "Claude",
    cliName: "Claude Code CLI",
    installUrl: "https://code.claude.com/docs/en/quickstart",
    Icon: ClaudeIcon,
    busyClass: "animate-spin-slow",
  },
  codex: {
    name: "OpenAI Codex",
    agent: "Codex",
    cliName: "OpenAI Codex CLI",
    installUrl: "https://github.com/openai/codex",
    Icon: CodexIcon,
    busyClass: "animate-spin-slow",
  },
  opencode: {
    name: "OpenCode",
    agent: "OpenCode",
    cliName: "OpenCode CLI",
    installUrl: "https://opencode.ai",
    Icon: OpenCodeIcon,
    busyClass: "animate-pulse-gentle",
  },
  ollama: {
    name: "Ollama",
    agent: "Ollama",
    cliName: "Ollama CLI",
    installUrl: "https://ollama.com",
    Icon: OllamaIcon,
    busyClass: "animate-bounce-gentle",
  },
};

/** The providers whose CLI is installed, asked each time `active` turns true; none while it is false. */
export function useAvailableAiProviders(active: boolean): AiProvider[] {
  const [available, setAvailable] = useState<AiProvider[]>([]);

  const [prevActive, setPrevActive] = useState(active);
  if (active !== prevActive) {
    setPrevActive(active);
    if (!active) setAvailable([]);
  }

  useEffect(() => {
    if (!active) return undefined;
    let current = true;
    // Each check already counts a failure as not installed
    void getAvailableAiProviders().then((providers) => {
      if (current) setAvailable(providers);
    });
    return () => {
      current = false;
    };
  }, [active]);

  return available;
}
