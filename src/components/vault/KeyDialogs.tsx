import { useId, useRef, useState, type FormEvent } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Input,
} from "../ui";
import { useVault } from "../../context/VaultContext";
import { CodeCopyButton } from "../editor/CodeCopyButton";

function KeyBox({ keyText }: { keyText: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md bg-bg-muted p-2.5">
      <code
        data-vault-key
        className="flex-1 font-mono text-xs text-text break-all select-text"
      >
        {keyText}
      </code>
      <CodeCopyButton text={keyText} className="shrink-0" />
    </div>
  );
}

interface GenerateKeyDialogProps {
  /** Null until the key is generated. */
  keyText: string | null;
  generating: boolean;
  onGenerate: () => void;
  onCancel: () => void;
  onDone: () => void;
}

export function GenerateKeyDialog({
  keyText,
  generating,
  onGenerate,
  onCancel,
  onDone,
}: GenerateKeyDialogProps) {
  const [saved, setSaved] = useState(false);
  const savedId = useId();

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        // Once the key exists, only Done closes the dialog.
        if (!open && keyText === null && !generating) onCancel();
      }}
    >
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {keyText === null
              ? "Private pages need a key"
              : "This workspace's key"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {keyText === null
              ? "Private pages are encrypted with a key before they sync. Generate one to continue."
              : "Store this key somewhere safe, like a password manager. Without it, private pages cannot be opened on another device or recovered."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {keyText !== null && (
          <>
            <KeyBox keyText={keyText} />
            <label
              htmlFor={savedId}
              className="flex items-center gap-2 text-sm text-text cursor-pointer"
            >
              <input
                id={savedId}
                type="checkbox"
                className="size-4 accent-accent"
                checked={saved}
                onChange={(e) => setSaved(e.target.checked)}
              />
              I saved this key somewhere safe
            </label>
          </>
        )}
        <AlertDialogFooter>
          {keyText === null ? (
            <>
              <AlertDialogCancel disabled={generating}>
                Cancel
              </AlertDialogCancel>
              <Button onClick={onGenerate} disabled={generating}>
                {generating ? "Generating..." : "Generate key"}
              </Button>
            </>
          ) : (
            <Button onClick={onDone} disabled={!saved}>
              Done
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface EnterKeyDialogProps {
  /** Resolves to the error to show, or null once the key is accepted. */
  onUnlock: (key: string) => Promise<string | null>;
  onCancel: () => void;
}

export function EnterKeyDialog({ onUnlock, onCancel }: EnterKeyDialogProps) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const keyId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUnlocking(true);
    setError(await onUnlock(key.trim()));
    setUnlocking(false);
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !unlocking) onCancel();
      }}
    >
      <AlertDialogContent
        className="max-w-lg"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <form onSubmit={handleSubmit} className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>Enter key</AlertDialogTitle>
            <AlertDialogDescription>
              Paste this workspace's key. On a device that has it, open
              Settings, then Private pages, then Show key.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <label htmlFor={keyId} className="text-sm font-medium text-text">
              Key
            </label>
            <Input
              ref={inputRef}
              id={keyId}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="aether-key-..."
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
            />
            {error && (
              <p className="text-sm text-red-500" role="alert">
                {error}
              </p>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={unlocking}>Cancel</AlertDialogCancel>
            <Button type="submit" disabled={unlocking || !key.trim()}>
              {unlocking ? "Unlocking..." : "Unlock"}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ShowKeyDialog({
  keyText,
  onClose,
}: {
  keyText: string;
  onClose: () => void;
}) {
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>This workspace's key</AlertDialogTitle>
          <AlertDialogDescription>
            Enter this key on another device to open this workspace's private
            pages there. Anyone with the key and access to the remote can read
            them, so keep it somewhere safe, like a password manager.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <KeyBox keyText={keyText} />
        <AlertDialogFooter>
          <AlertDialogCancel>Close</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface MakePublicDialogProps {
  title: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function MakePublicDialog({
  title,
  onConfirm,
  onCancel,
}: MakePublicDialogProps) {
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Make "{title}" public?</AlertDialogTitle>
          <AlertDialogDescription>
            On the next commit, this page and its sub-pages are committed
            without encryption, and the next sync sends them to the remote. Git
            history keeps that copy even if you make the page private again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button onClick={onConfirm}>Make public</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The key and make-public dialogs the vault asks for. */
export function VaultDialogs() {
  const vault = useVault();
  const dialog = vault?.dialog;
  if (!vault || !dialog) return null;
  const cancel = () => vault.closeDialog(false);
  switch (dialog.kind) {
    case "generate":
      return (
        <GenerateKeyDialog
          keyText={dialog.key}
          generating={vault.generating}
          onGenerate={() => void vault.generateKey()}
          onCancel={cancel}
          onDone={() => vault.closeDialog(true)}
        />
      );
    case "enter":
      return <EnterKeyDialog onUnlock={vault.unlock} onCancel={cancel} />;
    case "show":
      return <ShowKeyDialog keyText={dialog.key} onClose={cancel} />;
  }
  return (
    <MakePublicDialog
      title={dialog.title}
      onCancel={cancel}
      onConfirm={vault.confirmMakePublic}
    />
  );
}
