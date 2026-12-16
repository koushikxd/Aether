import { useCallback, useEffect, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { toast } from "sonner";
import { editorSave } from "../../context/editorSave";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { useOptionalTabs } from "../../context/TabsContext";
import { useTheme } from "../../context/ThemeContext";
import { isFileAsset, withDisplaySrcs } from "../../lib/assetPaths";
import { formatDateTime, formatRelative } from "../../lib/dates";
import { errorMessage } from "../../lib/errors";
import { shortcutHint } from "../../lib/shortcuts";
import { cn } from "../../lib/utils";
import {
  listPageVersions,
  readPageVersion,
  type PageVersion,
  type PageVersions,
} from "../../services/pages";
import { ArrowLeftIcon, SpinnerIcon } from "../icons";
import { useMobileShell } from "../mobile/useMobileShell";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  Button,
  IconButton,
  OpenSheetMarker,
} from "../ui";
import { scrollToHeading } from "./pageOutline";
import { clipboardText } from "./clipboard";
import { editorHandle } from "./editorHandle";
import { useEditorExtensions } from "./extensions";
import { useLinkClicks, type LinkTargets } from "./links";
import { useLatest } from "./useLatest";

export const NO_HISTORY =
  "Turn on Git under Version Control in Settings to keep older versions.";

const nothing = () => undefined;

interface VersionTextProps {
  pageId: string;
  markdown: string;
  onLeave: () => void;
}

function VersionText({ pageId, markdown, onLeave }: VersionTextProps) {
  const { pages, workspace } = usePagesData();
  const { selectPage } = usePagesActions();
  const tabs = useOptionalTabs();
  const { textDirection } = useTheme();
  const location = workspace ? { workspace, pageId } : null;

  const extensions = useEditorExtensions({
    slash: {
      onBlockMath: nothing,
      onInlineMath: nothing,
      onFile: nothing,
      onImage: nothing,
      onSubPage: nothing,
    },
    pages: () => [],
    hrefTo: () => null,
    onNewPage: nothing,
    onEditMath: nothing,
    isLoading: () => false,
    isFileAsset: (href) => !!location && isFileAsset(href, location),
  });
  const editor = useEditor({
    editable: false,
    textDirection,
    extensions,
    editorProps: {
      attributes: {
        "aria-label": "Older version",
        class:
          "prose prose-lg dark:prose-invert max-w-3xl mx-auto focus:outline-none px-6 pt-8 pb-12",
      },
      clipboardTextSerializer: clipboardText,
    },
    onCreate: ({ editor: created }) => {
      const manager = created.storage.markdown?.manager;
      created.commands.setContent(
        manager ? withDisplaySrcs(manager.parse(markdown), location) : markdown,
      );
    },
    immediatelyRender: false,
  });

  const targetsRef = useLatest<LinkTargets>({
    pages,
    fromId: pageId,
    open: (id, inNewTab) => {
      onLeave();
      if (inNewTab && tabs) tabs.openInNewTab(id);
      else void selectPage(id);
    },
  });
  const linkTargets = useCallback(() => targetsRef.current, [targetsRef]);
  const showHeading = useCallback(
    (slug: string) => !!editor && scrollToHeading(editor, slug),
    [editor],
  );
  useLinkClicks(editor, linkTargets, showHeading);

  return (
    <EditorContent
      editor={editor}
      dir={textDirection}
      className="text-text [&_:is(td,th)_:is(a,code)]:[overflow-wrap:anywhere]"
    />
  );
}

function Spinner() {
  return (
    <SpinnerIcon className="w-5 h-5 m-auto text-text-muted animate-spin" />
  );
}

function Message({ text, alert }: { text: string; alert?: boolean }) {
  return (
    <p
      role={alert ? "alert" : undefined}
      className="m-auto max-w-sm p-6 text-center text-sm text-text-muted"
    >
      {text}
    </p>
  );
}

type Loaded<T> = { value: T } | { error: string };

interface PageHistoryDialogProps {
  pageId: string;
  title: string;
  onClose: () => void;
}

export function PageHistoryDialog({
  pageId,
  title,
  onClose,
}: PageHistoryDialogProps) {
  const mobile = useMobileShell();
  const [history, setHistory] = useState<Loaded<PageVersions> | null>(null);
  const [selected, setSelected] = useState<PageVersion | null>(null);
  const [text, setText] = useState<Loaded<string> | null>(null);

  useEffect(() => {
    let current = true;
    const load = async () => {
      await editorSave.current?.flush();
      return listPageVersions(pageId);
    };
    load().then(
      (value) => {
        if (!current) return;
        setHistory({ value });
        if (!mobile) setSelected(value.versions[0] ?? null);
      },
      (err: unknown) => {
        if (!current) return;
        const error = errorMessage(
          err,
          "Could not read the page's older versions. Close this and try again.",
        );
        setHistory({ error });
      },
    );
    return () => {
      current = false;
    };
  }, [pageId, mobile]);

  useEffect(() => {
    if (!selected) return undefined;
    let current = true;
    readPageVersion(pageId, selected).then(
      (value) => {
        if (current) setText({ value });
      },
      (err: unknown) => {
        if (!current) return;
        setText({
          error: errorMessage(
            err,
            "This version could not be read. Close this and try again.",
          ),
        });
      },
    );
    return () => {
      current = false;
      setText(null);
    };
  }, [pageId, selected]);

  const back = () => (mobile && selected ? setSelected(null) : onClose());

  const restore = (markdown: string) => {
    onClose();
    editorHandle.current?.restore(markdown);
    toast.success("Version restored", {
      description: mobile
        ? "To go back to the text you had, tap the page, then Undo."
        : `${shortcutHint("undoDelete")} brings back the text you had.`,
    });
  };

  const versions =
    history && "value" in history ? history.value.versions : null;
  const unsaved =
    history && "value" in history && !history.value.currentCommitted;

  const list = versions && versions.length > 0 && (
    <ul
      aria-label="Older versions"
      className={cn(
        "overflow-y-auto overscroll-contain",
        mobile
          ? "min-h-0 flex-1 px-2 pb-[env(safe-area-inset-bottom)]"
          : "w-64 shrink-0 space-y-0.5 border-r border-border p-2",
      )}
    >
      {versions.map((version) => {
        const { commit, committed } = version;
        const current = commit === selected?.commit;
        return (
          <li key={commit}>
            <button
              type="button"
              aria-current={current}
              onClick={() => setSelected(version)}
              className={cn(
                "w-full cursor-pointer rounded-md text-left",
                mobile ? "min-h-14 px-3 py-2" : "px-2.5 py-1.5",
                current ? "bg-bg-muted" : "hover:bg-bg-muted",
              )}
            >
              <span
                className={cn(
                  "block text-text tabular-nums",
                  mobile ? "text-base" : "text-sm",
                )}
              >
                {formatDateTime(committed)}
              </span>
              <span
                className={cn(
                  "flex gap-1 text-text-muted",
                  mobile ? "text-sm" : "text-xs",
                )}
              >
                <span className="shrink-0">{formatRelative(committed)}</span>
                {version.title !== title && (
                  <span dir="auto" className="min-w-0 truncate">
                    · {version.title}
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  const reader = selected && (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        key={selected.commit}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
      >
        {!text ? (
          <Spinner />
        ) : "error" in text ? (
          <Message alert text={text.error} />
        ) : (
          <VersionText
            pageId={pageId}
            markdown={text.value}
            onLeave={onClose}
          />
        )}
      </div>
      <div
        className={cn(
          "flex items-center gap-3 border-t border-border px-5 py-3",
          mobile &&
            "flex-col items-stretch px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
        )}
      >
        {unsaved && (
          <p className="min-w-0 text-xs text-text-muted">
            The text you have now is not in a commit yet. Once you restore, only
            Undo brings it back.
          </p>
        )}
        <Button
          variant="primary"
          className={cn("shrink-0", mobile ? "h-12 text-base" : "ml-auto")}
          disabled={!text || "error" in text}
          onClick={() => text && "value" in text && restore(text.value)}
        >
          Restore
        </Button>
      </div>
    </div>
  );

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent
        sheet={false}
        aria-describedby={undefined}
        onOverlayClick={onClose}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          back();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (!mobile) editorHandle.current?.focus();
        }}
        className={cn(
          "flex flex-col gap-0 overflow-hidden p-0",
          mobile
            ? "inset-0 h-full max-h-none w-full max-w-none translate-x-0 translate-y-0 rounded-none border-0 pt-[env(safe-area-inset-top)]"
            : "h-[calc(100vh-6rem)] max-h-190 w-[calc(100vw-4rem)] max-w-5xl",
        )}
      >
        {mobile && <OpenSheetMarker />}
        <div
          className={cn(
            "flex shrink-0 items-center gap-1 border-b border-border",
            mobile ? "h-14 px-1" : "px-5 py-3",
          )}
        >
          {mobile && (
            <IconButton
              size="xl"
              aria-label="Back"
              className="size-12 shrink-0 rounded-full"
              onClick={back}
            >
              <ArrowLeftIcon className="w-5 h-5 stroke-[1.5]" />
            </IconButton>
          )}
          <AlertDialogTitle className="min-w-0 flex-1 truncate">
            {mobile && selected
              ? formatDateTime(selected.committed)
              : "Page history"}
          </AlertDialogTitle>
          {!mobile && (
            <Button variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
          )}
        </div>
        <div className="flex min-h-0 flex-1">
          {!history ? (
            <Spinner />
          ) : "error" in history ? (
            <Message alert text={history.error} />
          ) : !list ? (
            <Message text="No older versions yet. Each commit keeps one when the page has changed." />
          ) : mobile ? (
            (reader ?? list)
          ) : (
            <>
              {list}
              {reader}
            </>
          )}
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
