import { useId, useState, type FormEvent, type ReactNode } from "react";
import { usePagesActions } from "../../context/PagesContext";
import { cloneWorkspace } from "../../services/git";
import { errorMessage } from "../../lib/errors";
import { Button, Input } from "../ui";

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
      setError(errorMessage(err, "Could not clone the repository."));
    } finally {
      setCloning(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-bg-secondary">
      <form
        onSubmit={handleSubmit}
        className="max-w-md mx-auto px-5 pt-10 pb-8 flex flex-col gap-4"
      >
        <div>
          <h1 className="text-2xl text-text font-serif tracking-[-0.01em]">
            Clone your workspace
          </h1>
          <p className="mt-1 text-sm text-text-muted">
            Aether keeps your pages in a git repository. Clone it to this phone
            to read and edit them here.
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
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          )}
        </Field>
        <p className="-mb-2 text-sm font-medium text-text">Commit author</p>
        <Field label="Name">
          {(id) => (
            <Input
              id={id}
              required
              autoComplete="name"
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
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        {error && (
          <p role="alert" className="text-sm text-red-500">
            {error}
          </p>
        )}
        <Button type="submit" size="xl" variant="primary" disabled={cloning}>
          {cloning ? "Cloning..." : "Clone"}
        </Button>
      </form>
    </div>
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
