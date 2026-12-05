import { useEffect, useState, type ComponentType } from "react";
import { getAvailableAiProviders, type AiProvider } from "../../services/ai";
import { ClaudeIcon, CodexIcon, OllamaIcon, OpenCodeIcon } from "../icons";

interface AiProviderInfo {
  name: string;
  agent: string;
  cliName: string;
  installUrl: string;
  Icon: ComponentType<{ className?: string }>;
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

export function useAvailableAiProviders(active: boolean): AiProvider[] | null {
  const [available, setAvailable] = useState<AiProvider[] | null>(null);

  const [prevActive, setPrevActive] = useState(active);
  if (active !== prevActive) {
    setPrevActive(active);
    if (!active) setAvailable(null);
  }

  useEffect(() => {
    if (!active) return undefined;
    let current = true;
    void getAvailableAiProviders().then((providers) => {
      if (current) setAvailable(providers);
    });
    return () => {
      current = false;
    };
  }, [active]);

  return available;
}
