import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { usePagesActions } from "../../context/PagesContext";
import {
  getAuthor,
  hasToken,
  removeToken,
  setAuthor,
  setToken,
} from "../../services/git";
import { errorMessage } from "../../lib/errors";
import { isAndroid } from "../../lib/platform";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  IconButton,
  Input,
} from "../ui";
import { ArrowLeftIcon } from "../icons";
import { PrivatePagesSection } from "../settings/PrivatePagesSection";
import { Field, TokenHint } from "./CloneScreen";

/**
 * The phone's settings. The git account parts exist only on Android, where
 * the app cloned the workspace itself.
 */
export function MobileSettings({ onBack }: { onBack: () => void }) {
  return (
    <div className="h-full flex flex-col">
      <header className="h-12 shrink-0 flex items-center gap-1 px-2">
        <IconButton size="xl" aria-label="Back" onClick={onBack}>
          <ArrowLeftIcon className="w-5 h-5 stroke-[1.5]" />
        </IconButton>
        <h1 className="text-base font-medium">Settings</h1>
      </header>
      <div className="flex-1 overflow-y-auto px-5 pb-10 flex flex-col gap-8">
        {isAndroid && <TokenSection />}
        {isAndroid && <AuthorSection />}
        <PrivatePagesSection />
        {isAndroid && <RemoveWorkspaceSection onRemoved={onBack} />}
      </div>
    </div>
  );
}

function TokenSection() {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [token, setTokenText] = useState("");

  useEffect(() => {
    hasToken().then(setSaved, (err: unknown) =>
      toast.error(errorMessage(err, "Could not check for a saved token")),
    );
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await setToken(token.trim());
      setSaved(true);
      setTokenText("");
      toast.success("Token saved");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the token"));
    }
  };

  const remove = async () => {
    try {
      await removeToken();
      setSaved(false);
      toast.success("Token removed");
    } catch (err) {
      toast.error(errorMessage(err, "Could not remove the token"));
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-medium">Access token</h2>
        {saved !== null && (
          <p className="text-sm text-text-muted">
            {saved
              ? "A token is saved on this phone."
              : "No token is saved. Sync needs one."}
          </p>
        )}
      </div>
      <form onSubmit={save} className="flex flex-col gap-3">
        <Field label="New token" hint={<TokenHint />}>
          {(id) => (
            <Input
              id={id}
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setTokenText(e.target.value)}
            />
          )}
        </Field>
        <div className="flex gap-2">
          <Button type="submit" size="lg" disabled={!token.trim()}>
            Save token
          </Button>
          {saved && (
            <Button
              type="button"
              size="lg"
              variant="outline"
              onClick={() => void remove()}
            >
              Remove token
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}

function AuthorSection() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  useEffect(() => {
    getAuthor().then(
      (author) => {
        if (!author) return;
        setName(author.name);
        setEmail(author.email);
      },
      (err: unknown) =>
        toast.error(errorMessage(err, "Could not read the commit author")),
    );
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await setAuthor({ name: name.trim(), email: email.trim() });
      toast.success("Commit author saved");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the commit author"));
    }
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-medium">Commit author</h2>
        <p className="text-sm text-text-muted">
          The name and email on the commits this phone makes.
        </p>
      </div>
      <Field label="Name">
        {(id) => (
          <Input
            id={id}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <Field label="Email">
        {(id) => (
          <Input
            id={id}
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" size="lg" className="self-start">
        Save author
      </Button>
    </form>
  );
}

function RemoveWorkspaceSection({ onRemoved }: { onRemoved: () => void }) {
  const { removeWorkspace } = usePagesActions();
  const [confirming, setConfirming] = useState(false);

  // A refusal, such as changes not pushed yet, shows as a toast
  const remove = async () => {
    if (await removeWorkspace()) onRemoved();
  };

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-medium">Workspace</h2>
        <p className="text-sm text-text-muted">
          Removing it deletes the pages from this phone. Your repository keeps
          everything you pushed.
        </p>
      </div>
      <Button
        size="lg"
        variant="outline"
        className="self-start"
        onClick={() => setConfirming(true)}
      >
        Remove workspace
      </Button>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this workspace?</AlertDialogTitle>
            <AlertDialogDescription>
              Aether deletes its copy from this phone. To use it again, clone
              it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
