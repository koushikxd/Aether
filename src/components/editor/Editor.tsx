import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useCallback,
  useState,
  type ReactNode,
} from "react";
import {
  useEditor,
  EditorContent,
  type Editor as TiptapEditor,
} from "@tiptap/react";
import type { Content, EditorEvents, Range } from "@tiptap/core";
import type { MarkdownManager } from "@tiptap/markdown";
import { closeHistory, undoDepth } from "@tiptap/pm/history";
import { toast } from "sonner";
import { EditorState } from "@tiptap/pm/state";
import type { EditorProps as ViewProps } from "@tiptap/pm/view";
import { isWindows } from "../../lib/platform";
import { matchesShortcut, shortcutHint } from "../../lib/shortcuts";
import { useOptionalPages } from "../../context/PagesContext";
import { useOptionalTabs } from "../../context/TabsContext";
import { useOptionalVault } from "../../context/VaultContext";
import { TabStrip } from "./TabStrip";
import { useTheme } from "../../context/ThemeContext";
import { focusAndSelectTitle } from "./Title";
import { SearchToolbar } from "./SearchToolbar";
import { SelectionToolbar } from "./SelectionToolbar";
import { BlockHandle } from "./BlockHandle";
import { Outline } from "./Outline";
import { usePageOutline } from "./pageOutline";
import { MobileToolbar } from "./MobileToolbar";
import type { SlashCommandOptions } from "./SlashCommand";
import { useEditorExtensions } from "./extensions";
import { useLatest } from "./useLatest";
import { useFindReplace } from "./findReplace";
import { useEditorPopups } from "./useEditorPopups";
import { useAssets } from "./assets";
import {
  allowLineCut,
  clipboardText,
  cutLine,
  handlePaste,
  pasteHeadingLinkInSource,
  selectSourceLineToCut,
} from "./clipboard";
import { useLinkClicks, type LinkTargets } from "./links";
import {
  copyHeadingLink,
  headingAtCaret,
  headingTexts,
  renameOwnLinks,
} from "./headingLinks";
import { removedSubPages } from "./removedSubPages";
import { showTableMenu } from "./tableMenu";
import {
  editorAnchors,
  showInEditor,
  showInSource,
  sourceAnchors,
  type Anchors,
} from "./sourceMode";
import { usePageSource, type PreviewModeData } from "./pageSource";
import { cn, fileName } from "../../lib/utils";
import { plainTextFromMarkdown } from "../../lib/plainText";
import { formatDateTime } from "../../lib/dates";
import { errorMessage } from "../../lib/errors";
import { renamedHeadings } from "../../lib/headings";
import { leafOf, parentOf } from "../../lib/pageIds";
import { renameHeadings } from "../../services/pages";
import { PageActionsMenu } from "./PageActionsMenu";
import { Breadcrumbs } from "./Breadcrumbs";
import {
  isFileAsset,
  pageHref,
  PATH_ATTRS,
  withDisplaySrcs,
  withRelativeHeadingLinks,
  type PageLocation,
} from "../../lib/assetPaths";
import { changedTargets, editorMarkdown, withChangedTargets } from "./markdown";
import { IconButton, Tooltip } from "../ui";
import {
  copyPage,
  exportMarkdown,
  exportPageZip,
  type PageExportId,
} from "./pageExport";
import { editorHandle, type EditorHandle } from "./editorHandle";
import { editorSave, type EditorSave } from "../../context/editorSave";
import { useProvideHandle } from "../../lib/handle";
import { pageList } from "../pages/pageList";
import { exportPageHtml } from "./pageHtml";
import type { Page } from "../../types/page";
import { ExportZipDialog } from "../vault/ExportZipDialog";
import { ChangedElsewhereDialog } from "./ChangedElsewhereDialog";
import {
  SpinnerIcon,
  CircleCheckIcon,
  SearchIcon,
  MarkdownIcon,
  MarkdownOffIcon,
  ChevronRightIcon,
} from "../icons";
import { pageLink } from "./PageLinkSuggestion";

interface MobileSlots {
  headerStart: ReactNode;
  renderHeaderEnd: (view: { sourceMode: boolean }) => ReactNode;
  aboveContent: ReactNode;
}

interface EditorProps {
  sidebarVisible?: boolean;
  focusMode?: boolean;
  previewMode?: PreviewModeData;
  headerEnd?: ReactNode;
  mobile?: MobileSlots;
  onNewTab?: () => void;
}

const PAGE_ACTIONS_KEY = "aether:pageActionsOpen";
const SAVE_DELAY_MS = 500;
const NOT_AN_EDIT = "notAnEdit";

interface PendingSave {
  sourceText: string | null;
}

export function Editor({
  sidebarVisible,
  focusMode,
  previewMode,
  headerEnd,
  mobile,
  onNewTab,
}: EditorProps) {
  const source = usePageSource(previewMode);
  const pagesCtx = useOptionalPages();
  const currentPage = source.page;
  const savePage = source.save;
  const { hasExternalChanges, reloadVersion } = source;
  const reloadCurrentPage = source.reload;
  const consumePendingNewPage = pagesCtx?.consumePendingNewPage;
  const { textDirection } = useTheme();
  const [isSaving, setIsSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [menuPageId, setMenuPageId] = useState(currentPage?.id);
  if (currentPage?.id !== menuPageId) {
    setMenuPageId(currentPage?.id);
    setMenuOpen(false);
    setExportOpen(false);
  }
  const [actionsOpen, setActionsOpen] = useState(
    () => localStorage.getItem(PAGE_ACTIONS_KEY) === "true",
  );
  const [pageToExport, setPageToExport] = useState<{
    id: string;
    markdown: string;
    title: string;
    isPrivate: boolean;
  } | null>(null);

  const needsSidebarDelay = focusMode && sidebarVisible;
  const isSidebarActive = sidebarVisible && !focusMode;
  const [sourceMode, setSourceMode] = useState(false);
  const [sourceContent, setSourceContent] = useState("");
  const sourceSwitchRef = useRef<{ anchors: Anchors; md: string } | null>(null);
  const saveTimeoutRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<PendingSave | null>(null);
  const isLoadingRef = useRef(false);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const lastSaveRef = useRef<Promise<void>>(Promise.resolve());
  const renamesRef = useRef<
    { from: string; to: string; changes: Map<string, string> }[]
  >([]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const editorAreaRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<TiptapEditor | null>(null);
  const undoHistoryRef = useRef({});
  const loadedPageIdRef = useRef<string | null>(null);
  const headingsRef = useRef<string[]>([]);
  const caretHeadingRef = useRef<number | null>(null);
  const headingToShowRef = useRef<{ pageId: string; slug: string } | null>(
    null,
  );
  const heldRef = useRef(false);
  const [held, setHeld] = useState(false);
  const heldWaitersRef = useRef<(() => void)[]>([]);
  const hold = useCallback((on: boolean) => {
    heldRef.current = on;
    setHeld(on);
    if (!on) for (const done of heldWaitersRef.current.splice(0)) done();
  }, []);
  const tabs = useOptionalTabs();
  const vault = useOptionalVault();
  const currentPageIdRef = useLatest(currentPage?.id ?? null);
  const workspaceRef = useLatest(source.workspace);
  const sourceTextRef = useLatest(sourceMode ? sourceContent : null);
  const pagesCtxRef = useLatest(pagesCtx);
  const tabsRef = useLatest(tabs);

  const loadedPageLocation = useCallback((): PageLocation | null => {
    const workspace = workspaceRef.current;
    const pageId = loadedPageIdRef.current;
    return workspace && pageId ? { workspace, pageId } : null;
  }, [workspaceRef]);

  const getMarkdown = useCallback(
    (editorInstance: ReturnType<typeof useEditor>) =>
      editorInstance
        ? editorMarkdown(editorInstance, loadedPageLocation())
        : "",
    [loadedPageLocation],
  );

  const parseMarkdown = useCallback(
    (manager: MarkdownManager, markdown: string) =>
      withDisplaySrcs(manager.parse(markdown), loadedPageLocation()),
    [loadedPageLocation],
  );

  const showMarkdown = useCallback(
    (editorInstance: TiptapEditor, markdown: string) => {
      const manager = editorInstance.storage.markdown?.manager;
      const show = (content: Content) =>
        editorInstance
          .chain()
          .setMeta("addToHistory", false)
          .setMeta(NOT_AN_EDIT, true)
          .setContent(content)
          .run();
      isLoadingRef.current = true;
      try {
        show(manager ? parseMarkdown(manager, markdown) : markdown);
      } catch {
        show(markdown);
      } finally {
        isLoadingRef.current = false;
      }
    },
    [parseMarkdown],
  );

  const relinkEditor = useCallback((changes: Map<string, string>) => {
    const editorInstance = editorRef.current;
    if (!editorInstance || changes.size === 0) return;
    const { tr } = editorInstance.state;
    editorInstance.state.doc.descendants((node, pos) => {
      for (const mark of node.marks) {
        const href = changes.get(mark.attrs.href);
        if (mark.type.name === "link" && href) {
          tr.addMark(
            pos,
            pos + node.nodeSize,
            mark.type.create({ ...mark.attrs, href }),
          );
        }
      }
      const attr = PATH_ATTRS[node.type.name];
      const target = attr && changes.get(node.attrs[attr]);
      if (attr && target) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, [attr]: target });
      }
    });
    editorInstance.view.dispatch(
      tr.setMeta("addToHistory", false).setMeta(NOT_AN_EDIT, true),
    );
  }, []);

  const followRename = useCallback(
    (savedId: string, sent: string, page: Page) => {
      if (page.id === savedId) return;
      const manager = editorRef.current?.storage.markdown?.manager;
      const workspace = workspaceRef.current;
      const changes =
        manager && workspace
          ? changedTargets(
              withDisplaySrcs(manager.parse(sent), {
                workspace,
                pageId: savedId,
              }),
              withDisplaySrcs(manager.parse(page.content), {
                workspace,
                pageId: page.id,
              }),
            )
          : new Map<string, string>();
      renamesRef.current.push({ from: savedId, to: page.id, changes });
      if (loadedPageIdRef.current !== savedId) return;
      loadedPageIdRef.current = page.id;
      relinkEditor(changes);
    },
    [relinkEditor, workspaceRef],
  );

  const queue = useCallback(
    (
      pageId: string,
      write: (id: string, changes: Map<string, string>[]) => Promise<void>,
    ) => {
      const since = renamesRef.current.length;
      const written = saveChainRef.current.then(() => {
        let id = pageId;
        const changes: Map<string, string>[] = [];
        for (const rename of renamesRef.current.slice(since)) {
          if (rename.from !== id) continue;
          id = rename.to;
          changes.push(rename.changes);
        }
        return write(id, changes);
      });
      saveChainRef.current = written.catch(() => undefined);
      return written;
    },
    [],
  );

  const queueSave = useCallback(
    (
      pageId: string,
      content: (id: string, changes: Map<string, string>[]) => string,
    ) => {
      const save = queue(pageId, async (id, changes) => {
        const markdown = content(id, changes);
        setIsSaving(true);
        try {
          await savePage(markdown, id, (page) =>
            followRename(id, markdown, page),
          );
        } finally {
          setIsSaving(false);
        }
      });
      lastSaveRef.current = save;
      return save;
    },
    [queue, savePage, followRename],
  );

  const discardPendingSave = useCallback(() => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    pendingSaveRef.current = null;
  }, []);

  const flushPendingSave = useCallback(() => {
    const pending = pendingSaveRef.current;
    discardPendingSave();
    const editorInstance = editorRef.current;
    const pageId = loadedPageIdRef.current;
    if (!pending || !pageId || heldRef.current) {
      return saveChainRef.current;
    }
    if (pending.sourceText !== null) {
      const { sourceText } = pending;
      void queueSave(pageId, () => sourceText);
    } else if (editorInstance) {
      const doc = editorInstance.getJSON();
      void queueSave(pageId, (id, changes) => {
        const workspace = workspaceRef.current;
        return editorMarkdown(
          editorInstance,
          workspace ? { workspace, pageId: id } : null,
          changes.reduce(withChangedTargets, doc),
        );
      });
    }
    return saveChainRef.current;
  }, [queueSave, workspaceRef, discardPendingSave]);

  const updateHeadingLinks = useCallback(() => {
    const editorInstance = editorRef.current;
    const pageId = loadedPageIdRef.current;
    if (!editorInstance || !pageId || !workspaceRef.current) return;
    if (isLoadingRef.current || heldRef.current) return;
    const sourceText = sourceTextRef.current;
    const manager = editorInstance.storage.markdown?.manager;
    let { doc } = editorInstance.state;
    if (sourceText !== null && manager) {
      try {
        doc = editorInstance.schema.nodeFromJSON(manager.parse(sourceText));
      } catch {
        return;
      }
    }
    const headings = headingTexts(doc);
    const renamed = renamedHeadings(headingsRef.current, headings);
    if (!renamed) return;
    headingsRef.current = headings;
    if (renamed.length === 0) return;
    if (sourceText === null) {
      const { tr } = editorInstance.state;
      renameOwnLinks(tr, pageId, renamed);
      if (tr.docChanged) {
        editorInstance.view.dispatch(tr.setMeta("addToHistory", false));
        headingsRef.current = headingTexts(editorInstance.state.doc);
      }
    }
    void flushPendingSave();
    queue(pageId, (id) =>
      renameHeadings(id, renamed, sourceText !== null),
    ).catch((error: unknown) =>
      toast.error(
        errorMessage(
          error,
          "Could not update the links to the renamed heading. Fix them by hand.",
        ),
      ),
    );
  }, [queue, flushPendingSave, workspaceRef, sourceTextRef]);

  const scheduleSave = useCallback(
    (sourceText: string | null) => {
      if (!loadedPageIdRef.current) return;
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      pendingSaveRef.current = { sourceText };
      saveTimeoutRef.current = window.setTimeout(() => {
        const editorInstance = editorRef.current;
        const isInHeading =
          editorInstance?.isFocused &&
          headingAtCaret(editorInstance.state) !== null;
        if (sourceText === null && !isInHeading) updateHeadingLinks();
        void flushPendingSave();
      }, SAVE_DELAY_MS);
    },
    [flushPendingSave, updateHeadingLinks],
  );

  const save = useMemo(
    (): EditorSave => ({
      flush: async () => {
        if (sourceTextRef.current === null) updateHeadingLinks();
        await flushPendingSave();
        await lastSaveRef.current;
      },
      settle: async (onHeld) => {
        if (heldRef.current) {
          onHeld();
          await new Promise<void>((done) => heldWaitersRef.current.push(done));
        }
        await flushPendingSave();
        await lastSaveRef.current;
      },
      undoPoint: () =>
        editorRef.current && {
          history: undoHistoryRef.current,
          depth: undoDepth(editorRef.current.state),
          doc: editorRef.current.state.doc,
        },
      undo: () => editorRef.current?.commands.undo(),
      endUndoStep: () => {
        const view = editorRef.current?.view;
        view?.dispatch(closeHistory(view.state.tr));
      },
    }),
    [flushPendingSave, updateHeadingLinks, sourceTextRef],
  );
  useProvideHandle(editorSave, save);

  const popups = useEditorPopups(editorRef);
  const assets = useAssets(editorRef, source.assetWorkspace);

  const insertPageLink = useCallback((id: string, text: string) => {
    const fromId = loadedPageIdRef.current;
    if (!fromId) return;
    editorRef.current
      ?.chain()
      .focus()
      .insertContent(pageLink(text, pageHref(fromId, id)))
      .unsetMark("link")
      .run();
  }, []);

  const createSubPage = useCallback(async () => {
    const parentId = loadedPageIdRef.current;
    const ctx = pagesCtxRef.current;
    if (!parentId || !ctx) return;
    await ctx.createSubPage(parentId, (id) => {
      if (parentOf(id) !== loadedPageIdRef.current) return;
      insertPageLink(id, leafOf(id));
    });
  }, [pagesCtxRef, insertPageLink]);

  const linkNewPage = useCallback(
    async (title: string, range: Range) => {
      const editorInstance = editorRef.current;
      const parentId = loadedPageIdRef.current;
      const ctx = pagesCtxRef.current;
      if (!editorInstance || !parentId || !ctx) return;
      editorInstance
        .chain()
        .focus()
        .command(({ tr, state }) => {
          tr.replaceWith(range.from, range.to, state.schema.text(title));
          return true;
        })
        .run();

      let { from } = range;
      let to = from + title.length;
      const followEdits = ({
        transaction,
        appendedTransactions,
      }: EditorEvents["transaction"]) => {
        for (const { mapping } of [transaction, ...appendedTransactions]) {
          from = mapping.map(from, 1);
          to = mapping.map(to, -1);
        }
      };
      editorInstance.on("transaction", followEdits);
      await ctx.createLinkedSubPage(parentId, title, (id) => {
        const fromId = loadedPageIdRef.current;
        if (!fromId || parentOf(id) !== fromId || from >= to) return;
        const { tr, schema } = editorInstance.state;
        const href = pageHref(fromId, id);
        editorInstance.view.dispatch(
          tr
            .addMark(from, to, schema.marks.link.create({ href }))
            .removeStoredMark(schema.marks.link),
        );
      });
      editorInstance.off("transaction", followEdits);
    },
    [pagesCtxRef],
  );

  const slash: SlashCommandOptions = {
    onBlockMath: popups.addBlockMath,
    onInlineMath: popups.addInlineMath,
    onFile: () => void assets.pickFile(),
    onImage: () => void assets.pickImage(),
    onSubPage: () => void createSubPage(),
  };

  const extensions = useEditorExtensions({
    slash,
    pages: () => pagesCtxRef.current?.pages ?? null,
    hrefTo: (id) => {
      const fromId = loadedPageIdRef.current;
      return fromId ? pageHref(fromId, id) : null;
    },
    onNewPage: (title, range) => void linkNewPage(title, range),
    onEditMath: popups.editMath,
    isLoading: () => isLoadingRef.current,
    isFileAsset: (href) => {
      const location = loadedPageLocation();
      return !!location && isFileAsset(href, location);
    },
  });

  const { pasteImage } = assets;
  const titleGap = mobile ? "pt-8" : "pt-12";
  const editorProps = useMemo<ViewProps>(
    () => ({
      attributes: {
        class: `prose prose-lg dark:prose-invert max-w-3xl mx-auto focus:outline-none min-h-full px-6 ${titleGap} pb-24`,
        spellcheck: "true",
        autocorrect: "on",
        autocapitalize: "sentences",
      },
      clipboardTextSerializer: clipboardText,
      handleDOMEvents: { beforecut: allowLineCut, cut: cutLine },
      handleKeyDown: (_view, event) => {
        const pagesNow = pagesCtxRef.current;
        if (!matchesShortcut(event, "undoDelete")) return false;
        if (!pagesNow?.deletedSinceLastEdit()) return false;
        void pagesNow.undoDelete();
        return true;
      },
      handlePaste: (_view, event) =>
        handlePaste(editorRef.current, event, pasteImage, (markdown) => {
          const manager = editorRef.current?.storage.markdown?.manager;
          const location = loadedPageLocation();
          const pasted = location
            ? withRelativeHeadingLinks(markdown, location)
            : markdown;
          if (!manager) return null;
          const doc = parseMarkdown(manager, pasted);
          const [only, ...rest] = doc.content ?? [];
          const isInline =
            pasted !== markdown &&
            rest.length === 0 &&
            only?.type === "paragraph";
          return isInline ? (only.content ?? []) : doc;
        }),
    }),
    [pasteImage, parseMarkdown, titleGap, pagesCtxRef, loadedPageLocation],
  );

  const editor = useEditor({
    textDirection,
    extensions,
    editorProps,
    onCreate: ({ editor: editorInstance }) => {
      editorRef.current = editorInstance;
    },
    onFocus: () => updateHeadingLinks(),
    onBlur: () => {
      if (!pendingSaveRef.current) updateHeadingLinks();
    },
    onSelectionUpdate: ({ editor: editorInstance }) => {
      const left = caretHeadingRef.current;
      const at = headingAtCaret(editorInstance.state);
      caretHeadingRef.current = at;
      const hasLeft = left !== null && at !== left;
      if (hasLeft && !pendingSaveRef.current) updateHeadingLinks();
    },
    onUpdate: ({ transaction }) => {
      if (transaction.getMeta(NOT_AN_EDIT)) return;
      scheduleSave(null);
      const pageId = loadedPageIdRef.current;
      const removed = pageId && removedSubPages(transaction, pageId);
      if (!removed) return;
      const listed = new Set(pagesCtxRef.current?.pages.map(({ id }) => id));
      const ids = removed.ids.filter((id) => listed.has(id));
      if (ids.length > 0) popups.askToDelete(ids, removed.pos);
    },
    immediatelyRender: false,
  });

  const lastReloadVersionRef = useRef(0);

  const linkTargets = useCallback((): LinkTargets | null => {
    const ctx = pagesCtxRef.current;
    if (!ctx) return null;
    return {
      pages: ctx.pages,
      fromId: currentPageIdRef.current,
      open: (id, inNewTab, slug) => {
        headingToShowRef.current = slug ? { pageId: id, slug } : null;
        if (inNewTab && tabsRef.current) {
          tabsRef.current.openInNewTab(id);
        } else {
          void ctx.selectPage(id);
        }
      },
    };
  }, [currentPageIdRef, pagesCtxRef, tabsRef]);
  const find = useFindReplace(editor, currentPage?.id ?? null);
  const outline = usePageOutline(editor, scrollContainerRef);
  const showHeading = useCallback(
    (slug: string) => outline?.showHeading(slug) ?? false,
    [outline],
  );
  useLinkClicks(editor, linkTargets, showHeading);

  const copyLinkToHeading = useCallback(
    (pos: number) => {
      const location = loadedPageLocation();
      if (!editor || !location) return;
      void copyHeadingLink(editor.state.doc, pos, location);
    },
    [editor, loadedPageLocation],
  );

  useEffect(() => {
    if (!currentPage || !editor) {
      return;
    }

    const isSamePage = currentPage.id === loadedPageIdRef.current;

    if (!isSamePage) {
      updateHeadingLinks();
      void flushPendingSave();
      hold(false);
      setSourceMode(false);
    }

    if (isSamePage) {
      if (reloadVersion !== lastReloadVersionRef.current) {
        lastReloadVersionRef.current = reloadVersion;
        hold(false);
        discardPendingSave();
        setSourceContent(currentPage.content);
        const { from, to } = editor.state.selection;
        showMarkdown(editor, currentPage.content);
        headingsRef.current = headingTexts(editor.state.doc);
        const size = editor.state.doc.content.size;
        editor.commands.setTextSelection({
          from: Math.min(from, size),
          to: Math.min(to, size),
        });
      }
      return;
    }

    const isNewPage = loadedPageIdRef.current === null;
    const wasEmpty = !isNewPage && currentPage.content?.trim() === "";
    const loadingPageId = currentPage.id;

    loadedPageIdRef.current = loadingPageId;

    editor.commands.blur();
    const { doc, plugins } = editor.state;
    editor.view.updateState(EditorState.create({ doc, plugins }));
    undoHistoryRef.current = {};
    showMarkdown(editor, currentPage.content);
    headingsRef.current = headingTexts(editor.state.doc);

    const linked = headingToShowRef.current;
    headingToShowRef.current = null;
    const slug = linked?.pageId === loadingPageId ? linked.slug : null;
    const restored = tabsRef.current?.takeScrollRestore(loadingPageId) ?? 0;
    const scrollTop = slug ? 0 : restored;
    scrollContainerRef.current?.scrollTo(0, scrollTop);

    requestAnimationFrame(() => {
      if (loadedPageIdRef.current !== loadingPageId) {
        return;
      }

      scrollContainerRef.current?.scrollTo(0, scrollTop);
      if (slug) showHeading(slug);

      if (consumePendingNewPage?.(loadingPageId)) {
        if (!focusAndSelectTitle(editor)) {
          editor.commands.focus("start");
        }
        return;
      }

      if ((isNewPage || wasEmpty) && currentPage.content.trim() === "") {
        if (!pageList.current?.hasFocus()) {
          editor.commands.focus("start");
          editor.commands.selectAll();
        }
      }
    });
  }, [
    currentPage,
    editor,
    flushPendingSave,
    reloadVersion,
    consumePendingNewPage,
    showMarkdown,
    tabsRef,
    hold,
    discardPendingSave,
    updateHeadingLinks,
    showHeading,
  ]);

  useEffect(() => {
    scrollContainerRef.current?.scrollTo(0, 0);
  }, []);

  const flushOnUnmountRef = useLatest(() => {
    updateHeadingLinks();
    return flushPendingSave();
  });
  useEffect(
    () => () => {
      void flushOnUnmountRef.current();
    },
    [flushOnUnmountRef],
  );

  const exportZip = useCallback(() => {
    const id = loadedPageIdRef.current;
    if (!editor || !currentPage || !id) return false;
    const markdown = getMarkdown(editor);
    const title = currentPage.title;
    const page = { id, markdown, title, isPrivate: !!vault?.isPrivate(id) };
    if (vault?.containsPrivate(id)) {
      setPageToExport(page);
    } else {
      void exportPageZip(page.id, page.markdown, false);
    }
    return true;
  }, [editor, currentPage, getMarkdown, vault]);

  const runExport = useCallback(
    async (id: PageExportId): Promise<boolean> => {
      if (!editor || !currentPage) return false;
      const location = loadedPageLocation();
      const name = previewMode
        ? fileName(currentPage.id).replace(/\.[^.]+$/, "")
        : leafOf(currentPage.id);
      switch (id) {
        case "copyMarkdown":
          return copyPage(editor, location, "markdown");
        case "copyPlain":
          return copyPage(editor, location, "plain");
        case "copyHtml":
          return copyPage(editor, location, "html");
        case "print":
          window.print();
          return true;
        case "exportMarkdown":
          return exportMarkdown(editor, location, name);
        case "exportZip":
          return !previewMode && exportZip();
      }
      if (previewMode || !location) return false;
      void exportPageHtml(editor, location, name);
      return true;
    },
    [editor, currentPage, loadedPageLocation, exportZip, previewMode],
  );

  const toggleSourceMode = useCallback(() => {
    if (!editor) return;
    const container = scrollContainerRef.current;
    if (!sourceMode) {
      updateHeadingLinks();
      const md = getMarkdown(editor);
      sourceSwitchRef.current = {
        anchors: editorAnchors(editor, container),
        md,
      };
      setSourceContent(md);
      setSourceMode(true);
    } else {
      const textarea = container?.querySelector("textarea");
      sourceSwitchRef.current = {
        anchors: textarea
          ? sourceAnchors(textarea, sourceContent)
          : { top: 0, cursor: 0 },
        md: sourceContent,
      };
      showMarkdown(editor, sourceContent);
      setSourceMode(false);
    }
  }, [
    editor,
    sourceMode,
    sourceContent,
    getMarkdown,
    showMarkdown,
    updateHeadingLinks,
  ]);

  useLayoutEffect(() => {
    const switched = sourceSwitchRef.current;
    sourceSwitchRef.current = null;
    if (!switched) return undefined;

    if (sourceMode) {
      const textarea = scrollContainerRef.current?.querySelector("textarea");
      if (textarea) showInSource(textarea, switched.md, switched.anchors);
      return undefined;
    }
    if (!editor) return undefined;
    updateHeadingLinks();
    const frame = requestAnimationFrame(() => {
      if (!editor.view?.dom?.isConnected) return;
      showInEditor(editor, scrollContainerRef.current, switched.anchors);
    });
    return () => cancelAnimationFrame(frame);
  }, [sourceMode, editor, updateHeadingLinks]);

  const restore = useCallback(
    (markdown: string) => {
      if (!editor) return;
      if (sourceMode) toggleSourceMode();
      const manager = editor.storage.markdown?.manager;
      editor
        .chain()
        .command(({ tr }) => {
          closeHistory(tr).setMeta("uiEvent", "restore");
          return true;
        })
        .setContent(manager ? parseMarkdown(manager, markdown) : markdown)
        .run();
    },
    [editor, sourceMode, toggleSourceMode, parseMarkdown],
  );

  const findBarRef = useRef<HTMLDivElement>(null);
  const openFind = find.open;
  const openLink = popups.openLink;
  const handle = useMemo((): EditorHandle | null => {
    if (!editor || !currentPage || !outline) return null;
    return {
      focus: () => {
        if (editor.view?.dom?.isConnected) editor.view.focus();
      },
      contains: (node) => editor.view.dom.contains(node),
      inFindBar: (node) => !!findBarRef.current?.contains(node),
      find: openFind,
      openLink,
      toggleSourceMode,
      restore,
      outline,
      openExportMenu: () => {
        setMenuOpen(true);
        requestAnimationFrame(() => setExportOpen(true));
      },
      runExport,
    };
  }, [
    editor,
    currentPage,
    openFind,
    openLink,
    toggleSourceMode,
    restore,
    outline,
    runExport,
  ]);
  useEffect(
    () => (handle ? editorHandle.provide(handle) : undefined),
    [handle],
  );

  const handleSourceChange = useCallback(
    (value: string) => {
      setSourceContent(value);
      scheduleSave(value);
    },
    [scheduleSave],
  );

  useEffect(() => {
    if (!hasExternalChanges) return;
    if (pendingSaveRef.current) {
      hold(true);
    } else {
      void reloadCurrentPage();
    }
  }, [hasExternalChanges, reloadCurrentPage, hold]);

  const overwriteExternalChanges = useCallback(() => {
    hold(false);
    scheduleSave(sourceMode ? sourceContent : null);
    void flushPendingSave();
  }, [sourceMode, sourceContent, scheduleSave, flushPendingSave, hold]);

  if (!currentPage) {
    return (
      <div className="flex-1 flex flex-col bg-bg">
        {!isWindows && (
          <div
            className="h-10 shrink-0 flex items-end px-4 pb-1"
            data-tauri-drag-region
          ></div>
        )}
        <div className="flex-1 flex items-center justify-center">
          <SpinnerIcon className="w-6 h-6 text-text-muted animate-spin" />
        </div>
      </div>
    );
  }

  const getPageText = () =>
    sourceMode
      ? plainTextFromMarkdown(sourceContent)
      : (editor?.getText({ blockSeparator: "\n" }) ?? "");
  const fade = cn(
    "transition-opacity duration-400",
    needsSidebarDelay && "delay-200",
    focusMode ? "opacity-0 pointer-events-none" : "opacity-100",
  );

  const pageActions = !mobile && (
    <div className="titlebar-no-drag flex items-center gap-px shrink-0">
      {hasExternalChanges ? null : isSaving ? (
        <Tooltip content="Saving...">
          <div className="h-7 w-7 flex items-center justify-center">
            <SpinnerIcon className="w-4.5 h-4.5 text-text-muted/40 stroke-[1.5] animate-spin" />
          </div>
        </Tooltip>
      ) : (
        <Tooltip content="All changes saved">
          <div className="h-7 w-7 flex items-center justify-center rounded-full">
            <CircleCheckIcon className="w-4.5 h-4.5 mt-px stroke-[1.5] text-text-muted/40" />
          </div>
        </Tooltip>
      )}
      <div
        className="page-actions"
        data-folded={actionsOpen || menuOpen ? undefined : ""}
      >
        <div>
          <Tooltip content={`Find in page (${shortcutHint("findInPage")})`}>
            <IconButton
              aria-label="Find in page"
              onClick={() => find.open(false)}
            >
              <SearchIcon className="w-4.25 h-4.25 stroke-[1.6]" />
            </IconButton>
          </Tooltip>
          <Tooltip
            content={`${sourceMode ? "View formatted" : "View Markdown source"} (${shortcutHint("sourceMode")})`}
          >
            <IconButton
              aria-label={
                sourceMode ? "View formatted" : "View Markdown source"
              }
              onClick={toggleSourceMode}
            >
              {sourceMode ? (
                <MarkdownOffIcon className="w-4.75 h-4.75 stroke-[1.4]" />
              ) : (
                <MarkdownIcon className="w-4.75 h-4.75 stroke-[1.4]" />
              )}
            </IconButton>
          </Tooltip>
          <PageActionsMenu
            page={currentPage}
            inWorkspace={!previewMode}
            open={menuOpen}
            onOpenChange={(open) => {
              setMenuOpen(open);
              if (!open) setExportOpen(false);
            }}
            exportOpen={exportOpen}
            onExportOpenChange={setExportOpen}
            runExport={runExport}
            getText={getPageText}
          />
        </div>
      </div>
      <IconButton
        className="page-actions-toggle"
        title={actionsOpen ? "Hide page actions" : "Show page actions"}
        aria-expanded={actionsOpen}
        onClick={() => {
          setActionsOpen(!actionsOpen);
          localStorage.setItem(PAGE_ACTIONS_KEY, String(!actionsOpen));
        }}
      >
        <ChevronRightIcon className="w-4 h-4 stroke-[1.8]" />
      </IconButton>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col bg-bg overflow-hidden">
      <div
        className={cn(
          "h-11 shrink-0 flex items-center justify-between px-3 transition-colors duration-400",
          !isSidebarActive && !mobile && (isWindows ? "pl-11" : "pl-28"),
          tabs && isSidebarActive && "pl-0",
          mobile && "h-14 px-1",
          tabs && !focusMode && "bg-bg-muted",
        )}
        data-tauri-drag-region
      >
        <div
          className={cn(
            "flex-1 h-full flex items-center gap-1 min-w-0",
            tabs && !isSidebarActive && "border-l border-border",
            fade,
          )}
          data-tauri-drag-region
          data-editor-header-start
        >
          {mobile ? (
            mobile.headerStart
          ) : tabs && onNewTab ? (
            <TabStrip onNewTab={onNewTab} />
          ) : (
            <span className="text-xs text-text-muted mb-px truncate">
              {formatDateTime(currentPage.modified)}
            </span>
          )}
        </div>
        <div
          className={cn(
            "titlebar-no-drag flex items-center gap-px shrink-0 ml-2 empty:hidden",
            fade,
          )}
        >
          {!tabs && pageActions}
          {mobile?.renderHeaderEnd({ sourceMode })}
          {headerEnd}
        </div>
      </div>
      {tabs && (
        <div
          data-page-bar
          className={cn(
            "h-11 shrink-0 flex items-center gap-2 pl-4 pr-3",
            fade,
          )}
        >
          <Breadcrumbs pageId={currentPage.id} title={currentPage.title} />
          <div className="ml-auto">{pageActions}</div>
        </div>
      )}

      <div data-editor-content-area className="flex-1 relative overflow-hidden">
        <div
          data-editor-scroll
          ref={scrollContainerRef}
          onScroll={(e) => tabs?.reportScroll(e.currentTarget.scrollTop)}
          className={cn(
            "absolute inset-0 overflow-y-auto overflow-x-hidden",
            mobile && "overscroll-contain",
          )}
          dir={textDirection}
        >
          {mobile?.aboveContent}
          {sourceMode ? (
            <div className="h-full">
              <textarea
                value={sourceContent}
                onChange={(e) => handleSourceChange(e.target.value)}
                onKeyDown={selectSourceLineToCut}
                onPaste={(e) =>
                  pasteHeadingLinkInSource(e, loadedPageLocation())
                }
                wrap="off"
                dir={textDirection}
                className={cn(
                  "w-full h-full bg-transparent text-text focus:outline-none resize-none px-6 pb-24 mx-auto block",
                  titleGap,
                )}
                style={{
                  maxWidth: "var(--editor-max-width, 48rem)",
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.875em",
                  lineHeight: "var(--editor-line-height)",
                  tabSize: 2,
                }}
                spellCheck={false}
              />
            </div>
          ) : (
            <>
              {find.toolbar && (
                <div className="sticky top-2 z-10 animate-in fade-in slide-in-from-top-4 duration-200 pointer-events-none pr-2 flex justify-end">
                  <div ref={findBarRef} className="pointer-events-auto">
                    <SearchToolbar {...find.toolbar} />
                  </div>
                </div>
              )}
              {editor && outline && !mobile && !focusMode && (
                <Outline
                  editor={editor}
                  outline={outline}
                  containerRef={scrollContainerRef}
                />
              )}
              <div
                ref={editorAreaRef}
                className="h-full relative"
                onContextMenu={(e) => {
                  if (editor && !mobile) void showTableMenu(editor, e);
                }}
              >
                <EditorContent
                  editor={editor}
                  className="h-full text-text [&_:is(td,th)_:is(a,code)]:[overflow-wrap:anywhere]"
                />
                {editor &&
                  (mobile ? (
                    <MobileToolbar
                      editor={editor}
                      slash={slash}
                      onLink={popups.openLink}
                      onImage={pasteImage}
                      onLinkPage={(page) => insertPageLink(page.id, page.title)}
                      onLinkNewPage={(title) =>
                        void linkNewPage(title, editor.state.selection)
                      }
                    />
                  ) : (
                    <>
                      <BlockHandle
                        editor={editor}
                        containerRef={editorAreaRef}
                        onCopyHeadingLink={
                          previewMode ? undefined : copyLinkToHeading
                        }
                      />
                      <SelectionToolbar
                        editor={editor}
                        onLink={popups.openLink}
                      />
                    </>
                  ))}
              </div>
            </>
          )}
        </div>
      </div>
      <ChangedElsewhereDialog
        open={hasExternalChanges && held}
        onLoad={() => void reloadCurrentPage()}
        onKeep={overwriteExternalChanges}
      />
      {pageToExport && (
        <ExportZipDialog
          title={`Export "${pageToExport.title}"`}
          description="This page and its sub-pages, with their assets, in one zip."
          privateWarning={
            pageToExport.isPrivate
              ? "This is a private page. It and its sub-pages are exported unencrypted."
              : undefined
          }
          onExport={(includePrivate) =>
            void exportPageZip(
              pageToExport.id,
              pageToExport.markdown,
              includePrivate,
            )
          }
          onClose={() => setPageToExport(null)}
        />
      )}
    </div>
  );
}
