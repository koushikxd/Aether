import { useState, useRef, useEffect, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { SpinnerIcon } from "../icons";
import { AI_PROVIDERS } from "./providers";
import { checkAiCli, type AiProvider } from "../../services/ai";
import { useSettings } from "../../context/SettingsContext";
import { DEFAULT_OLLAMA_MODEL } from "../../lib/settings";
import { errorMessage } from "../../lib/errors";

interface AiEditModalProps {
  open: boolean;
  provider: AiProvider;
  onBack: () => void; // Go back to command palette
  /** `ollamaModel` is the model to run, read by Ollama only. */
  onExecute: (prompt: string, ollamaModel: string) => Promise<void>;
  isExecuting: boolean;
}

export function AiEditModal({
  open,
  provider,
  onBack,
  onExecute,
  isExecuting,
}: AiEditModalProps) {
  const [prompt, setPrompt] = useState("");
  const [cliInstalled, setCliInstalled] = useState<boolean | null>(null);
  const { settings, update } = useSettings();
  const [ollamaModel, setOllamaModel] = useState(settings.ollamaModel);
  const inputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const {
    Icon: ProviderIcon,
    agent: providerName,
    cliName,
    installUrl,
  } = AI_PROVIDERS[provider];

  useEffect(() => {
    if (open && inputRef.current && cliInstalled && !isExecuting) {
      inputRef.current.focus();
    }
  }, [open, cliInstalled, isExecuting]);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    // A check that fails shows the install hint, as a missing CLI does
    void checkAiCli(provider)
      .catch(() => false)
      .then((installed) => {
        if (active) setCliInstalled(installed);
      });
    return () => {
      active = false;
    };
  }, [open, provider]);

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setPrompt("");
      setCliInstalled(null);
    } else setOllamaModel(settings.ollamaModel);
  }

  // On the window, so Escape still works while the input is disabled
  useEffect(() => {
    if (!open) return undefined;

    const handleEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onBack();
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [open, onBack]);

  const handleExecute = async () => {
    if (!prompt.trim() || isExecuting || !cliInstalled) return;

    // An empty field, which shows the default as its placeholder, unsets it
    const model = ollamaModel.trim();
    if (provider === "ollama" && model !== settings.ollamaModel) {
      update({ ollamaModel: model || null }).catch((error: unknown) =>
        toast.error(
          errorMessage(error, "Could not save the Ollama model. Try again."),
        ),
      );
    }

    await onExecute(prompt, model || DEFAULT_OLLAMA_MODEL);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleExecute();
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center py-11 px-4 pointer-events-none">
      <div className="relative w-full max-w-2xl bg-bg rounded-xl shadow-2xl overflow-hidden border border-border animate-slide-down pointer-events-auto">
        <div className="border-b border-border">
          <div className="flex items-center gap-3 px-4.5 py-3.5">
            <ProviderIcon className="w-5 h-5 text-text-muted" />
            <input
              ref={inputRef}
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                cliInstalled === false
                  ? `${cliName} not installed`
                  : "Describe how to edit the current page..."
              }
              disabled={isExecuting || cliInstalled === false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="flex-1 text-[17px] bg-transparent outline-none text-text placeholder-text-muted/50 disabled:opacity-50"
            />
            {isExecuting && (
              <SpinnerIcon className="w-5 h-5 animate-spin text-text-muted shrink-0" />
            )}
          </div>
        </div>

        <div className="p-4.5 space-y-3">
          {isExecuting ? (
            <div className="flex items-center gap-2 text-sm text-text-muted">
              <SpinnerIcon className="w-4 h-4 animate-spin" />
              <span>{providerName} is editing your page...</span>
            </div>
          ) : cliInstalled === false ? (
            <>
              <div className="text-sm space-y-0.5 p-3 bg-orange-500/10 rounded-md ">
                <div className="font-medium text-orange-700 dark:text-orange-400">
                  {cliName} not found
                </div>
                <div className="text-orange-700/80 dark:text-orange-400/80">
                  {providerName} edits need {cliName}.{" "}
                  <a
                    href={installUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-orange-700 dark:text-orange-400 font-medium hover:underline"
                  >
                    Install {cliName}
                  </a>
                  , then restart Aether.
                </div>
              </div>
              <div className="w-full flex justify-between">
                <div className="flex items-center gap-1.5 text-sm text-text-muted">
                  <kbd className="text-xs px-1.5 py-0.5 rounded-md bg-bg-muted text-text-muted">
                    Esc
                  </kbd>
                  <span>to go back</span>
                </div>
              </div>
            </>
          ) : cliInstalled === null ? (
            <div className="flex items-center gap-2 text-sm text-text-muted">
              <SpinnerIcon className="w-4 h-4 animate-spin" />
              <span>Checking for {cliName}...</span>
            </div>
          ) : (
            <>
              {provider === "ollama" && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-text-muted shrink-0">
                      Ollama model:
                    </span>
                    <input
                      ref={modelInputRef}
                      type="text"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder={DEFAULT_OLLAMA_MODEL}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      className="flex-1 text-sm bg-bg-muted rounded-md px-2.5 py-1.5 outline-none text-text placeholder-text-muted/50 border border-border focus:border-text-muted transition-colors"
                    />
                  </div>
                </div>
              )}
              <div className="text-sm space-y-1 p-3 bg-bg-muted rounded-md">
                <span className="font-medium text-text">How does it work?</span>{" "}
                <span className="text-text-muted">
                  {provider === "ollama"
                    ? "Ollama edits this page with a model on this computer, unless you choose a cloud model. It reads no other files."
                    : `${providerName} edits this page through ${cliName}, which sends the page to its model. It can also read other files, private pages included.`}
                </span>
              </div>

              <div className="w-full flex justify-between">
                <div className="flex items-center gap-1.5 text-sm text-text-muted">
                  <kbd className="text-xs px-1.5 py-0.5 rounded-md bg-bg-muted text-text-muted">
                    Esc
                  </kbd>
                  <span>to go back</span>
                </div>
                <div className="flex items-center gap-1.5 text-sm text-text-muted">
                  <kbd className="text-xs px-1.5 py-0.5 rounded-md bg-bg-muted text-text-muted">
                    Enter
                  </kbd>
                  <span>to submit</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
