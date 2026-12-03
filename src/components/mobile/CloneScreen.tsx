import { useId, useState, type FormEvent, type ReactNode } from "react";
import { usePagesActions } from "../../context/PagesContext";
import { cloneWorkspace } from "../../services/git";
import { errorMessage } from "../../lib/errors";
import { Button, Input } from "../ui";
import { useKeyboardInset } from "./useKeyboardInset";

/** What the token needs, for the clone screen and Settings. */
export function TokenHint() {
  return (
    <p className="text-sm text-text-muted">
      Use a fine-grained personal access token with Contents read and write
      access to this repository.
    </p>
  );
}

/** First launch on Android: the workspace is a clone of the user's repository. */
export function CloneScreen() {
  const { setWorkspace } = usePagesActions();
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [cloning, setCloning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyboard = useKeyboardInset();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCloning(true);
    setError(null);
    try {
      const path = await cloneWorkspace({
        url: url.trim(),
        token: token.trim(),
        authorName: name.trim(),
        authorEmail: email.trim(),
      });
      await setWorkspace(path);
    } catch (err) {
      setError(
        errorMessage(
          err,
          "Could not clone the repository. Check the URL and token, then try again.",
        ),
      );
    } finally {
      setCloning(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="h-full flex flex-col bg-bg-secondary"
    >
      <div className="flex-1 overflow-y-auto overscroll-contain">
        <div className="max-w-md mx-auto px-5 pt-10 pb-6 flex flex-col gap-4">
          <div>
            <h1 className="text-2xl text-text font-serif tracking-[-0.01em]">
              Clone your workspace
            </h1>
            <p className="mt-1 text-sm text-text-muted">
              Aether keeps your pages in a git repository. Clone it to this
              phone to read and edit them here.
            </p>
          </div>
          <Field label="Repository URL">
            {(id) => (
              <Input
                id={id}
                type="url"
                required
                placeholder="https://github.com/you/notes.git"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                className="h-12 rounded-xl"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            )}
          </Field>
          <Field label="Access token" hint={<TokenHint />}>
            {(id) => (
              <Input
                id={id}
                type="password"
                required
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="next"
                className="h-12 rounded-xl"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            )}
          </Field>
          <p className="-mb-2 pt-2 text-[13px] font-medium text-text-muted">
            Commit author
          </p>
          <Field label="Name">
            {(id) => (
              <Input
                id={id}
                required
                autoComplete="name"
                enterKeyHint="next"
                className="h-12 rounded-xl"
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
                autoComplete="email"
                autoCapitalize="none"
                enterKeyHint="go"
                className="h-12 rounded-xl"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
          {error && (
            <p
              role="alert"
              className="text-sm text-red-500 [overflow-wrap:anywhere]"
            >
              {error}
            </p>
          )}
        </div>
      </div>
      {/* Pinned to the bottom, and above the keyboard while it is up */}
      <div
        className="shrink-0 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
        style={keyboard ? { paddingBottom: keyboard + 12 } : undefined}
      >
        <Button
          type="submit"
          size="xl"
          variant="primary"
          disabled={cloning}
          className="w-full max-w-md mx-auto flex h-12 rounded-xl text-base"
        >
          {cloning ? "Cloning..." : "Clone"}
        </Button>
      </div>
    </form>
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
}

/** A labelled input; Settings uses it too. */
export function Field({ label, hint, children }: FieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm text-text">
        {label}
      </label>
      {children(id)}
      {hint}
    </div>
  );
}
