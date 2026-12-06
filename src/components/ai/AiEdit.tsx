import { useCallback, useState } from "react";
import { toast } from "sonner";
import { editorSave } from "../../context/editorSave";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { createHandle, useProvideHandle } from "../../lib/handle";
import { followMoves } from "../../lib/pageEvents";
import { errorMessage } from "../../lib/errors";
import { runAiEdit, type AiProvider } from "../../services/ai";
import { AiEditModal } from "./AiEditModal";
import { AiResponseToast } from "./AiResponseToast";
import { AI_PROVIDERS } from "./providers";

const openHandle = createHandle<(provider: AiProvider) => void>();

export function openAiEdit(provider: AiProvider) {
  openHandle.current?.(provider);
}

export function AiEdit({ onBack }: { onBack: () => void }) {
  const { currentPage } = usePagesData();
  const { reloadCurrentPage } = usePagesActions();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [provider, setProvider] = useState<AiProvider>("claude");

  const show = useCallback((picked: AiProvider) => {
    setProvider(picked);
    setOpen(true);
  }, []);
  useProvideHandle(openHandle, show);

  const back = useCallback(() => {
    setOpen(false);
    onBack();
  }, [onBack]);

  const run = async (prompt: string, model: string) => {
    if (!currentPage) {
      toast.error("Open a page, then choose Edit with AI.");
      return;
    }
    setEditing(true);
    try {
      const moves = followMoves();
      try {
        await editorSave.current?.settle(() => {});
      } finally {
        moves.stop();
      }
      const output = await runAiEdit(
        provider,
        moves.newIdOf(currentPage.id),
        prompt,
        model,
      ).finally(reloadCurrentPage);
      setOpen(false);
      toast(<AiResponseToast output={output} provider={provider} />, {
        duration: Infinity,
        closeButton: true,
        className: "!min-w-[450px] !max-w-[600px]",
      });
    } catch (error) {
      toast.error(
        <div className="space-y-1">
          <div className="font-medium">AI edit failed</div>
          <div className="text-xs">
            {errorMessage(error, "Could not run the AI edit. Try again.")}
          </div>
        </div>,
        { duration: Infinity, closeButton: true },
      );
    } finally {
      setEditing(false);
    }
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40"
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />
      )}
      <AiEditModal
        open={open}
        provider={provider}
        onBack={back}
        onExecute={run}
        isExecuting={editing}
      />
      {editing && (
        <div className="fixed inset-0 bg-bg/50 backdrop-blur-sm z-50 flex items-center justify-center">
          <AiBusy provider={provider} />
        </div>
      )}
    </>
  );
}

function AiBusy({ provider }: { provider: AiProvider }) {
  const { Icon, agent, busyClass } = AI_PROVIDERS[provider];
  return (
    <div className="flex items-center gap-2">
      <Icon className={`w-4.5 h-4.5 fill-text-muted ${busyClass}`} />
      <div className="text-sm font-medium text-text">
        {agent} is editing your page...
      </div>
    </div>
  );
}
