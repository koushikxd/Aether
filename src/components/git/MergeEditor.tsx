import { useId, useState } from "react";
import type {
  ConflictChunk,
  ConflictFile,
  ConflictResolution,
  ResolvedFile,
} from "../../services/git";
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
} from "../ui";
import { ArrowLeftIcon, CheckIcon, ChevronRightIcon, LockIcon } from "../icons";
import { cn } from "../../lib/utils";

type Pick = "ours" | "theirs" | "both";
type ConflictPart = Extract<ConflictChunk, { kind: "conflict" }>;

interface Draft {
  /** The pick of each conflict, by chunk index. */
  picks: Partial<Record<number, Pick>>;
  result: string;
  /** The user typed in the result since the last pick. */
  edited: boolean;
  /** What Save stored. For pick-only files, the kept side. */
  saved: ConflictResolution | null;
}

type Confirm =
  | { kind: "cancel" }
  | { kind: "replace"; index: number; pick: Pick };

const PICKS: [Pick, string][] = [
  ["ours", "This device"],
  ["theirs", "Other device"],
  ["both", "Both"],
];

// Context longer than this shows only its first and last lines
const COLLAPSE_OVER = 8;
const EDGE_LINES = 3;

const codeText = "whitespace-pre-wrap break-words font-mono text-xs";

function pickText(chunk: ConflictPart, pick: Pick | undefined): string {
  if (pick === "ours") return chunk.ours;
  if (pick === "theirs") return chunk.theirs;
  if (pick === undefined) return "";
  // The last line of a file can lack its newline
  return chunk.ours && !chunk.ours.endsWith("\n")
    ? `${chunk.ours}\n${chunk.theirs}`
    : chunk.ours + chunk.theirs;
}

function buildResult(chunks: ConflictChunk[], picks: Draft["picks"]): string {
  return chunks
    .map((chunk, i) =>
      chunk.kind === "same" ? chunk.text : pickText(chunk, picks[i]),
    )
    .join("");
}

/** The saved resolution, unless the result changed after saving. */
function resolutionOf(draft: Draft): ConflictResolution | null {
  const { saved } = draft;
  return saved?.kind === "text" && saved.content !== draft.result
    ? null
    : saved;
}

function splitPath(path: string): { name: string; folder: string } {
  const slash = path.lastIndexOf("/");
  return {
    name: path.slice(slash + 1).replace(/\.md$/, ""),
    folder: slash < 0 ? "" : path.slice(0, slash),
  };
}

function SameChunk({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const lines = text.replace(/\n$/, "").split("\n");
  const className = cn(codeText, "px-3 text-text-muted/70");
  if (expanded || lines.length <= COLLAPSE_OVER) {
    return <pre className={className}>{lines.join("\n")}</pre>;
  }
  return (
    <div>
      <pre className={className}>{lines.slice(0, EDGE_LINES).join("\n")}</pre>
      <Button
        variant="link"
        size="xs"
        className="px-3"
        onClick={() => setExpanded(true)}
      >
        Show {lines.length - 2 * EDGE_LINES} more lines
      </Button>
      <pre className={className}>{lines.slice(-EDGE_LINES).join("\n")}</pre>
    </div>
  );
}

function Side({ label, text }: { label: string; text: string }) {
  return (
    <div className="min-w-0 px-3 py-2.5">
      <p className="mb-1.5 text-xs font-medium text-text-muted">{label}</p>
      {text ? (
        <pre className={cn(codeText, "text-text")}>{text}</pre>
      ) : (
        <p className="text-xs italic text-text-muted">Empty</p>
      )}
    </div>
  );
}

interface ConflictCardProps {
  number: number;
  chunk: ConflictPart;
  pick: Pick | undefined;
  onPick: (pick: Pick) => void;
  /** The two sides one above the other, for a phone. */
  stacked?: boolean;
}

function ConflictCard({
  number,
  chunk,
  pick,
  onPick,
  stacked,
}: ConflictCardProps) {
  return (
    <fieldset
      aria-label={`Conflict ${number}`}
      className="min-w-0 overflow-hidden rounded-lg border border-border"
    >
      <div
        className={cn(
          "grid divide-border",
          stacked ? "grid-cols-1 divide-y" : "grid-cols-2 divide-x",
        )}
      >
        <Side label="This device" text={chunk.ours} />
        <Side label="Other device" text={chunk.theirs} />
      </div>
      <div className="flex gap-1.5 border-t border-border bg-bg-secondary px-3 py-2">
        {PICKS.map(([value, label]) => (
          <Button
            key={value}
            size="xs"
            variant={pick === value ? "primary" : "outline"}
            aria-pressed={pick === value}
            className={cn(stacked && "h-11 flex-1 text-sm")}
            onClick={() => onPick(value)}
          >
            {label}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

interface ConflictStepperProps {
  chunks: ConflictChunk[];
  picks: Draft["picks"];
  onPick: (index: number, pick: Pick) => void;
}

/** A phone's view of a file's conflicts: one at a time, without the shared text. */
function ConflictStepper({ chunks, picks, onPick }: ConflictStepperProps) {
  const [step, setStep] = useState(0);
  const conflicts = chunks.flatMap((chunk, index) =>
    chunk.kind === "conflict" ? [{ chunk, index }] : [],
  );
  const current = conflicts[step];
  // As on desktop, a file without a conflict chunk shows only its result
  if (!current) return null;
  return (
    <section aria-label="Changes" className="space-y-3">
      <div className="flex items-center gap-1.5">
        <p className="flex-1 text-sm text-text-muted">
          Conflict {step + 1} of {conflicts.length}
        </p>
        <Button
          size="sm"
          variant="outline"
          aria-label="Previous conflict"
          className="h-11 px-4"
          disabled={step === 0}
          onClick={() => setStep(step - 1)}
        >
          Previous
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-label="Next conflict"
          className="h-11 px-4"
          disabled={step === conflicts.length - 1}
          onClick={() => setStep(step + 1)}
        >
          Next
        </Button>
      </div>
      <ConflictCard
        stacked
        number={step + 1}
        chunk={current.chunk}
        pick={picks[current.index]}
        onPick={(pick) => onPick(current.index, pick)}
      />
    </section>
  );
}

/** A conflicting file's name and folder, and whether it is private or resolved. */
function FileLabel({
  file,
  resolved,
}: {
  file: ConflictFile;
  resolved: boolean;
}) {
  const { name, folder } = splitPath(file.path);
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-sm font-medium text-text">
          <span className="truncate">{name}</span>
          {file.isPrivate && (
            <>
              <LockIcon className="w-3.5 h-3.5 shrink-0 text-text-muted" />
              <span className="sr-only">Private</span>
            </>
          )}
        </span>
        {folder && (
          <span className="block truncate text-xs text-text-muted">
            {folder}
          </span>
        )}
      </span>
      {resolved && (
        <>
          <CheckIcon className="h-4 w-4 shrink-0 text-text-muted" />
          <span className="sr-only">Resolved</span>
        </>
      )}
    </>
  );
}

function sideStatus(deleted: boolean, device: string): string {
  return `${deleted ? "Deleted" : "Changed"} on ${device}`;
}

interface MergeEditorProps {
  /** The conflicting files; never empty. */
  files: ConflictFile[];
  /** Resolves every file and finishes the merge. Returns an error message on failure. */
  onFinish: (resolved: ResolvedFile[]) => Promise<string | null>;
  /** Aborts the merge. Returns an error message on failure. */
  onCancel: () => Promise<string | null>;
  /**
   * The phone layout: full screen, a page and a conflict at a time. It shows
   * while `open`; `onClose` hides it and keeps the merge and the picks.
   */
  mobile?: { open: boolean; onClose: () => void };
}

export function MergeEditor({
  files,
  onFinish,
  onCancel,
  mobile,
}: MergeEditorProps) {
  const resultId = useId();
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(
      files.map((f) => [
        f.path,
        {
          picks: {},
          result: buildResult(f.chunks, {}),
          edited: false,
          saved: null,
        },
      ]),
    ),
  );
  const [selected, setSelected] = useState(files[0].path);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const file = files.find((f) => f.path === selected) ?? files[0];
  const fileIndex = files.indexOf(file);
  const draft = drafts[file.path];
  const resolved = files.flatMap((f) => {
    const resolution = resolutionOf(drafts[f.path]);
    return resolution ? [{ path: f.path, resolution }] : [];
  });
  const isResolved = (path: string) => resolved.some((r) => r.path === path);
  const allPicked = file.chunks.every(
    (chunk, i) => chunk.kind === "same" || draft.picks[i],
  );
  const canSave = !isResolved(file.path) && (draft.edited || allPicked);
  const kept = draft.saved?.kind === "text" ? undefined : draft.saved?.kind;

  const update = (patch: Partial<Draft>) =>
    setDrafts((all) => ({
      ...all,
      [file.path]: { ...all[file.path], ...patch },
    }));

  const applyPick = (index: number, pick: Pick) => {
    const picks = { ...draft.picks, [index]: pick };
    update({ picks, result: buildResult(file.chunks, picks), edited: false });
  };

  const choose = (index: number, pick: Pick) =>
    draft.edited
      ? setConfirm({ kind: "replace", index, pick })
      : applyPick(index, pick);

  const save = () => {
    update({ saved: { kind: "text", content: draft.result } });
    const next = files.find((f) => f.path !== file.path && !isResolved(f.path));
    if (next) setSelected(next.path);
  };

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    // On success the merge is over and this editor unmounts
    const failure = await action();
    if (failure) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <>
      <AlertDialog open={mobile?.open ?? true}>
        <AlertDialogContent
          sheet={false}
          className={cn(
            "flex flex-col gap-0 p-0",
            mobile
              ? "inset-0 h-full max-h-none w-full max-w-none translate-x-0 translate-y-0 rounded-none border-0 pt-[env(safe-area-inset-top)]"
              : "h-[calc(100vh-6rem)] max-h-190 w-[calc(100vw-4rem)] max-w-5xl",
          )}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <div className="flex items-start gap-1 border-b border-border px-5 py-4">
            {mobile && (
              <IconButton
                size="xl"
                aria-label="Back"
                className="-my-3 -ml-3.5 size-12 shrink-0 rounded-full"
                onClick={mobile.onClose}
              >
                <ArrowLeftIcon className="w-5 h-5 stroke-[1.5]" />
              </IconButton>
            )}
            <AlertDialogHeader className="min-w-0 flex-1 text-left">
              <AlertDialogTitle>Resolve conflicts</AlertDialogTitle>
              <AlertDialogDescription>
                These pages changed on this device and on another one. Pick what
                to keep in each.
              </AlertDialogDescription>
            </AlertDialogHeader>
          </div>

          <div className={cn("flex min-h-0 flex-1", mobile && "flex-col")}>
            {mobile ? (
              <nav
                aria-label="Conflicting pages"
                className="flex shrink-0 items-center gap-2 border-b border-border px-1 py-1"
              >
                <IconButton
                  size="xl"
                  aria-label="Previous page"
                  className="size-12 rounded-full"
                  disabled={fileIndex === 0}
                  onClick={() => setSelected(files[fileIndex - 1].path)}
                >
                  <ChevronRightIcon className="w-5 h-5 rotate-180" />
                </IconButton>
                <span className="shrink-0 text-xs text-text-muted">
                  Page {fileIndex + 1} of {files.length}
                </span>
                <FileLabel file={file} resolved={isResolved(file.path)} />
                <IconButton
                  size="xl"
                  aria-label="Next page"
                  className="size-12 rounded-full"
                  disabled={fileIndex === files.length - 1}
                  onClick={() => setSelected(files[fileIndex + 1].path)}
                >
                  <ChevronRightIcon className="w-5 h-5" />
                </IconButton>
              </nav>
            ) : (
              <ul
                aria-label="Conflicting pages"
                className="w-56 shrink-0 space-y-0.5 overflow-y-auto border-r border-border p-2"
              >
                {files.map((f) => (
                  <li key={f.path}>
                    <button
                      type="button"
                      onClick={() => setSelected(f.path)}
                      aria-current={f.path === file.path}
                      title={f.path}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left",
                        f.path === file.path
                          ? "bg-bg-muted"
                          : "hover:bg-bg-muted",
                      )}
                    >
                      <FileLabel file={f} resolved={isResolved(f.path)} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div
              key={file.path}
              className={cn(
                "min-w-0 flex-1 overflow-y-auto",
                mobile ? "overscroll-contain p-4" : "p-5",
              )}
            >
              {file.pickOnly ? (
                <div className="space-y-3">
                  <p className="text-sm text-text-muted">
                    {file.oursDeleted || file.theirsDeleted
                      ? "It was deleted on one device and changed on the other."
                      : "This file can't be combined."}{" "}
                    Pick the version to keep.
                  </p>
                  <div
                    className={cn(
                      "grid gap-3",
                      mobile ? "grid-cols-1" : "grid-cols-2",
                    )}
                  >
                    {(["ours", "theirs"] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        aria-pressed={kept === side}
                        onClick={() => update({ saved: { kind: side } })}
                        className={cn(
                          "cursor-pointer rounded-lg border p-4 text-left",
                          kept === side
                            ? "border-accent bg-bg-muted"
                            : "border-border hover:bg-bg-muted",
                        )}
                      >
                        <span className="block text-sm font-medium text-text">
                          {side === "ours"
                            ? "Keep this device's version"
                            : "Keep other device's version"}
                        </span>
                        <span className="mt-0.5 block text-xs text-text-muted">
                          {side === "ours"
                            ? sideStatus(file.oursDeleted, "this device")
                            : sideStatus(
                                file.theirsDeleted,
                                "the other device",
                              )}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {mobile ? (
                    <ConflictStepper
                      chunks={file.chunks}
                      picks={draft.picks}
                      onPick={choose}
                    />
                  ) : (
                    <section aria-label="Changes" className="space-y-3">
                      {file.chunks.map((chunk, i) => {
                        if (chunk.kind === "same") {
                          return <SameChunk key={i} text={chunk.text} />;
                        }
                        return (
                          <ConflictCard
                            key={i}
                            number={
                              file.chunks
                                .slice(0, i)
                                .filter((c) => c.kind === "conflict").length + 1
                            }
                            chunk={chunk}
                            pick={draft.picks[i]}
                            onPick={(pick) => choose(i, pick)}
                          />
                        );
                      })}
                    </section>
                  )}
                  <div className="mt-5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor={resultId}
                        className="text-sm font-medium text-text"
                      >
                        Result
                      </label>
                      <Button
                        size="sm"
                        variant="primary"
                        className={cn(mobile && "h-11 px-5")}
                        disabled={!canSave}
                        onClick={save}
                      >
                        Save
                      </Button>
                    </div>
                    <textarea
                      id={resultId}
                      value={draft.result}
                      onChange={(e) =>
                        update({ result: e.target.value, edited: true })
                      }
                      spellCheck={false}
                      className={cn(
                        codeText,
                        "min-h-60 w-full resize-y rounded-md border border-border bg-bg px-3 py-2 text-text",
                        "focus-visible:border-accent focus-visible:outline-none",
                      )}
                    />
                  </div>
                </>
              )}
            </div>
          </div>

          <div
            className={cn(
              "flex items-center gap-3 border-t border-border px-5 py-3",
              mobile &&
                "flex-wrap px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
            )}
          >
            {error && (
              <p
                role="alert"
                className="min-w-0 break-words text-sm text-red-500"
              >
                {error}
              </p>
            )}
            <div
              className={cn(
                "ml-auto flex shrink-0 gap-2",
                mobile &&
                  "w-full [&>button]:h-12 [&>button]:flex-1 [&>button]:text-base",
              )}
            >
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setConfirm({ kind: "cancel" })}
              >
                Cancel sync
              </Button>
              <Button
                variant="primary"
                disabled={busy || resolved.length < files.length}
                onClick={() => void run(() => onFinish(resolved))}
              >
                Finish sync
              </Button>
            </div>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      {confirm && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setConfirm(null);
          }}
        >
          <AlertDialogContent>
            {confirm.kind === "replace" ? (
              <>
                <AlertDialogHeader>
                  <AlertDialogTitle>Replace your edits?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Changing a pick rebuilds the result from your picks, and the
                    text you typed in it is lost.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep my edits</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => applyPick(confirm.index, confirm.pick)}
                  >
                    Replace edits
                  </AlertDialogAction>
                </AlertDialogFooter>
              </>
            ) : (
              <>
                <AlertDialogHeader>
                  <AlertDialogTitle>Cancel sync?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Your pages go back to how they were before the sync, and the
                    picks and edits you made here are discarded. The other
                    device's changes stay on the remote for the next sync.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep resolving</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void run(onCancel)}>
                    Cancel sync
                  </AlertDialogAction>
                </AlertDialogFooter>
              </>
            )}
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}
