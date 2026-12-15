import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { getVersion } from "@tauri-apps/api/app";
import { usePagesActions } from "../../context/PagesContext";
import { useSettings } from "../../context/SettingsContext";
import { useTheme } from "../../context/ThemeContext";
import { useVault } from "../../context/VaultContext";
import {
  getAuthor,
  hasToken,
  removeToken,
  setAuthor,
  setToken,
  type CommitAuthor,
} from "../../services/git";
import { errorMessage } from "../../lib/errors";
import { isAndroid } from "../../lib/platform";
import { cn } from "../../lib/utils";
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
  Input,
} from "../ui";
import { ArrowLeftIcon } from "../icons";
import { DeleteForeverDialog } from "../settings/DeleteForeverDialog";
import { archivedDetail, useArchive } from "../settings/useArchive";
import type { ArchivedPage } from "../../services/pages";
import { AppBarButton } from "./AppBarButton";
import { showApkUpdateToast } from "./apkUpdate";
import { Field, TokenHint } from "./CloneScreen";

export function MobileSettings({ onBack }: { onBack: () => void }) {
  return (
    <div className="h-full flex flex-col">
      <header className="h-16 shrink-0 flex items-center gap-1 px-1">
        <AppBarButton aria-label="Back" onClick={onBack}>
          <ArrowLeftIcon className="w-5.5 h-5.5 stroke-[1.5]" />
        </AppBarButton>
        <h1 className="text-[22px] font-medium tracking-[-0.01em]">Settings</h1>
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] flex flex-col gap-6">
        <ThemeGroup />
        {isAndroid && (
          <Group title="Sync">
            <TokenRow />
            <AuthorRow />
          </Group>
        )}
        <PrivatePagesGroup />
        <ArchiveGroup />
        {isAndroid && (
          <Group title="Workspace">
            <RemoveWorkspaceRow onRemoved={onBack} />
          </Group>
        )}
        {isAndroid && (
          <Group title="About">
            <UpdateRow />
          </Group>
        )}
      </div>
    </div>
  );
}

function Group({
  title,
  footer,
  children,
}: {
  title: string;
  footer?: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 className="px-4 pb-2 text-sm font-medium text-text-muted">{title}</h2>
      <div className="overflow-hidden rounded-3xl bg-bg-secondary divide-y divide-border dark:bg-bg-muted">
        {children}
      </div>
      {footer && <p className="px-4 pt-2 text-sm text-text-muted">{footer}</p>}
    </section>
  );
}

function Row({
  title,
  detail,
  danger,
  onClick,
}: {
  title: string;
  detail?: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full min-h-16 flex flex-col justify-center px-4 py-3 text-left cursor-pointer",
        danger ? "text-red-500" : "text-text",
      )}
    >
      <span className="text-base">{title}</span>
      {detail && (
        <span className="text-sm text-text-muted [overflow-wrap:anywhere]">
          {detail}
        </span>
      )}
    </button>
  );
}

const THEMES = [
  { mode: "system", label: "System" },
  { mode: "light", label: "Light" },
  { mode: "dark", label: "Dark" },
] as const;

function ThemeGroup() {
  const { theme, setTheme } = useTheme();
  return (
    <Group title="Appearance" footer="System follows this device's dark mode.">
      <fieldset className="flex gap-1 p-1.5">
        <legend className="sr-only">Theme</legend>
        {THEMES.map(({ mode, label }) => (
          <label
            key={mode}
            className="flex-1 h-11 flex items-center justify-center rounded-[18px] text-[15px] text-text-muted cursor-pointer transition-colors duration-150 has-checked:bg-bg has-checked:text-text has-checked:font-medium has-checked:shadow-sm dark:has-checked:bg-bg-emphasis"
          >
            <input
              type="radio"
              name="theme"
              value={mode}
              checked={theme === mode}
              onChange={() => setTheme(mode)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </fieldset>
    </Group>
  );
}

function FormSheet({
  title,
  open,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  children: ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent aria-describedby={undefined} onOverlayClick={onClose}>
        <form onSubmit={onSubmit} className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
          </AlertDialogHeader>
          {children}
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function TokenRow() {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [token, setTokenText] = useState("");
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  useEffect(() => {
    hasToken().then(setSaved, (err: unknown) =>
      toast.error(
        errorMessage(
          err,
          "Could not check for a saved token. Reopen Settings to try again.",
        ),
      ),
    );
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await setToken(token.trim());
      setSaved(true);
      setTokenText("");
      setOpen(false);
      toast.success("Token saved");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the token. Try again."));
    }
  };

  const remove = async () => {
    try {
      await removeToken();
      setSaved(false);
      toast.success("Token removed");
    } catch (err) {
      toast.error(errorMessage(err, "Could not remove the token. Try again."));
    }
  };

  return (
    <>
      <Row
        title="Access token"
        detail={
          saved === null
            ? "\u00a0"
            : saved
              ? "A token is saved on this phone."
              : "No token is saved. Sync needs one."
        }
        onClick={() => setOpen(true)}
      />
      <FormSheet
        title="Access token"
        open={open}
        onClose={() => setOpen(false)}
        onSubmit={(e) => void save(e)}
      >
        <Field label="New token" hint={<TokenHint />}>
          {(id) => (
            <Input
              id={id}
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              className="h-12 rounded-xl"
              value={token}
              onChange={(e) => setTokenText(e.target.value)}
            />
          )}
        </Field>
        <AlertDialogFooter>
          {saved && (
            <Button
              type="button"
              variant="ghost"
              className="text-red-500 hover:text-red-500"
              onClick={() => {
                setOpen(false);
                setConfirmingRemove(true);
              }}
            >
              Remove token
            </Button>
          )}
          <Button type="submit" variant="primary" disabled={!token.trim()}>
            Save token
          </Button>
        </AlertDialogFooter>
      </FormSheet>
      <AlertDialog open={confirmingRemove} onOpenChange={setConfirmingRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the access token?</AlertDialogTitle>
            <AlertDialogDescription>
              Sync stops on this phone until you save a token again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>
              Remove token
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function AuthorRow() {
  const [author, setSavedAuthor] = useState<CommitAuthor | null>(null);
  const [draft, setDraft] = useState<CommitAuthor | null>(null);

  useEffect(() => {
    getAuthor().then(setSavedAuthor, (err: unknown) =>
      toast.error(
        errorMessage(
          err,
          "Could not read the commit author. Reopen Settings to try again.",
        ),
      ),
    );
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const next = { name: draft.name.trim(), email: draft.email.trim() };
    try {
      await setAuthor(next);
      setSavedAuthor(next);
      setDraft(null);
      toast.success("Commit author saved");
    } catch (err) {
      toast.error(
        errorMessage(err, "Could not save the commit author. Try again."),
      );
    }
  };

  return (
    <>
      <Row
        title="Commit author"
        detail={author ? `${author.name}, ${author.email}` : "Not set"}
        onClick={() => setDraft(author ?? { name: "", email: "" })}
      />
      <FormSheet
        title="Commit author"
        open={draft !== null}
        onClose={() => setDraft(null)}
        onSubmit={(e) => void save(e)}
      >
        <p className="-mt-2 text-sm text-text-muted">
          The name and email on the commits this phone makes.
        </p>
        <Field label="Name">
          {(id) => (
            <Input
              id={id}
              required
              autoComplete="name"
              enterKeyHint="next"
              className="h-12 rounded-xl"
              value={draft?.name ?? ""}
              onChange={(e) =>
                setDraft((d) => d && { ...d, name: e.target.value })
              }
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
              enterKeyHint="done"
              className="h-12 rounded-xl"
              value={draft?.email ?? ""}
              onChange={(e) =>
                setDraft((d) => d && { ...d, email: e.target.value })
              }
            />
          )}
        </Field>
        <AlertDialogFooter>
          <Button type="submit" variant="primary">
            Save author
          </Button>
        </AlertDialogFooter>
      </FormSheet>
    </>
  );
}

function PrivatePagesGroup() {
  const { status, generateKey, enterKey, showKey } = useVault();
  return (
    <Group
      title="Private pages"
      footer="Encrypted before each commit, so only devices with this workspace's key can read them. To make a page private, open it and select the three dots at the top."
    >
      {status &&
        (!status.hasVault ? (
          <Row
            title="Generate key"
            detail="Private pages need a key before they sync."
            onClick={() => void generateKey()}
          />
        ) : status.unlocked ? (
          <Row
            title="Show key"
            detail="Enter it on another device to read private pages there."
            onClick={() => void showKey()}
          />
        ) : (
          <Row
            title="Enter key"
            detail="Private pages stay locked on this device until you enter the key."
            onClick={enterKey}
          />
        ))}
    </Group>
  );
}

function ArchiveGroup() {
  const { archiveDays } = useSettings().settings;
  const { pages, restore, deleteForever } = useArchive();
  const [open, setOpen] = useState<ArchivedPage | null>(null);
  const [deleting, setDeleting] = useState<ArchivedPage[] | null>(null);
  return (
    <Group
      title="Archive"
      footer={
        pages?.length === 0
          ? "The archive is empty. Deleted pages wait here until you need them back or their time is up."
          : "Deleted pages stay on this device only."
      }
    >
      {pages?.map((page) => (
        <Row
          key={page.key}
          title={page.title}
          detail={archivedDetail(page, archiveDays)}
          onClick={() => setOpen(page)}
        />
      ))}
      <AlertDialog
        open={open !== null}
        onOpenChange={(next) => !next && setOpen(null)}
      >
        <AlertDialogContent onOverlayClick={() => setOpen(null)}>
          <AlertDialogHeader>
            <AlertDialogTitle>{open?.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {open && archivedDetail(open, archiveDays)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              variant="ghost"
              className="text-red-500 hover:text-red-500"
              onClick={() => {
                setDeleting(open && [open]);
                setOpen(null);
              }}
            >
              Delete forever
            </Button>
            <AlertDialogAction onClick={() => open && void restore(open)}>
              Restore
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <DeleteForeverDialog
        pages={deleting}
        onClose={() => setDeleting(null)}
        onConfirm={(confirmed) => void deleteForever(confirmed)}
      />
    </Group>
  );
}

function UpdateRow() {
  const [version, setVersion] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    getVersion().then(setVersion, () => setVersion("unknown"));
  }, []);

  const check = async () => {
    if (checking) return;
    setChecking(true);
    const result = await showApkUpdateToast();
    setChecking(false);
    if (result === "no-update") {
      toast.success("Aether is up to date");
    } else if (result === "offline") {
      toast.error(
        "Could not reach GitHub to check for updates. Check your connection and try again.",
      );
    } else if (result === "error") {
      toast.error("Could not check for updates. Try again later.");
    }
  };

  return (
    <Row
      title="Check for updates"
      detail={checking ? "Checking..." : `Aether ${version}`}
      onClick={() => void check()}
    />
  );
}

function RemoveWorkspaceRow({ onRemoved }: { onRemoved: () => void }) {
  const { removeWorkspace } = usePagesActions();
  const [confirming, setConfirming] = useState(false);

  const remove = async () => {
    if (await removeWorkspace()) onRemoved();
  };

  return (
    <>
      <Row
        title="Remove workspace"
        detail="Deletes the pages and the access token from this phone. Your repository keeps every page."
        danger
        onClick={() => setConfirming(true)}
      />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this workspace?</AlertDialogTitle>
            <AlertDialogDescription>
              Aether deletes the pages, the archive, and the access token from
              this phone. Your repository keeps every page that is not in the
              archive. To use the workspace here again, clone it with a token.
              The private pages key stays, so private pages unlock when you do.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>
              Remove workspace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
