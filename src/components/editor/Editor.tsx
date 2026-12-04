import {
  Fragment,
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
import type { Content } from "@tiptap/core";
import type { MarkdownManager } from "@tiptap/markdown";
import type { EditorProps as ViewProps } from "@tiptap/pm/view";
import { toast } from "sonner";
import { isWindows } from "../../lib/platform";
import { shortcutDescription, shortcutHint } from "../../lib/shortcuts";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useOptionalPages } from "../../context/PagesContext";
import { useOptionalTabs } from "../../context/TabsContext";
import { useOptionalVault } from "../../context/VaultContext";
import { TabStrip } from "./TabStrip";
import { useTheme } from "../../context/ThemeContext";
import { focusAndSelectTitle } from "./Title";
import { SearchToolbar } from "./SearchToolbar";
import { SelectionToolbar } from "./SelectionToolbar";
import { BlockHandle } from "./BlockHandle";
import { MobileToolbar } from "./MobileToolbar";
import type { SlashCommandOptions } from "./SlashCommand";
import { useEditorExtensions } from "./extensions";
import { useLatest } from "./useLatest";
import { useFindReplace } from "./findReplace";
import { useEditorPopups } from "./useEditorPopups";
import { useAssets } from "./assets";
import { clipboardMarkdown, handlePaste } from "./clipboard";
import { useLinkClicks, type LinkTargets } from "./links";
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
import { leafOf, parentOf } from "../../lib/pageIds";
import { PageInfoPanel } from "./PageInfoPanel";
import {
  pageHref,
  PATH_ATTRS,
  withDisplaySrcs,
  type PageLocation,
} from "../../lib/assetPaths";
import { changedTargets, editorMarkdown, withChangedTargets } from "./markdown";
import { IconButton, Tooltip } from "../ui";
import {
  copyPage,
  exportMarkdown,
  exportPageZip,
  PAGE_EXPORT_IDS,
  PAGE_EXPORTS,
  type PageExportId,
} from "./pageExport";
import { editorHandle, type EditorHandle } from "./editorHandle";
import { pageList } from "../pages/pageList";
import { exportPageHtml } from "./pageHtml";
import type { Page } from "../../types/page";
import { ExportZipDialog } from "../vault/ExportZipDialog";
import { ChangedElsewhereDialog } from "./ChangedElsewhereDialog";
import {
  SpinnerIcon,
  CircleCheckIcon,
  ShareIcon,
  PinIcon,
  SearchIcon,
  MarkdownIcon,
  MarkdownOffIcon,
  FolderPlusIcon,
  ChevronRightIcon,
} from "../icons";
import { menuItemClass, menuSeparatorClass } from "../ui/menu";

/** The phone layout's parts of the page view, which has no tabs, export, or block handle. */
interface MobileSlots {
  /** In place of the tab strip. */
  headerStart: ReactNode;
  /** In place of the save state and the page's buttons. */
  renderHeaderEnd: (view: { sourceMode: boolean }) => ReactNode;
  /** Above the page's text, scrolling with it. */
  aboveContent: ReactNode;
}

interface EditorProps {
  sidebarVisible?: boolean;
  focusMode?: boolean;
  previewMode?: PreviewModeData;
  onAddToWorkspace?: () => void;
  addToWorkspaceDisabled?: boolean;
  mobile?: MobileSlots;
  /** Opens a page in a new tab, from the + after the tabs. */
  onNewTab?: () => void;
}

// Device-wide, so the header looks the same in every workspace and window
const PAGE_ACTIONS_KEY = "aether:pageActionsOpen";

export function Editor({
  sidebarVisible,
  focusMode,
  previewMode,
  onAddToWorkspace,
  addToWorkspaceDisabled,
  mobile,
  onNewTab,
}: EditorProps) {
  const source = usePageSource(previewMode);
  // Workspace features, which a preview file has none of
  const pagesCtx = useOptionalPages();
  const currentPage = source.page;
  const savePage = source.save;
  const { hasExternalChanges, reloadVersion } = source;
  const reloadCurrentPage = source.reload;
  const setPendingSaveFlush = pagesCtx?.setPendingSaveFlush;
  const setEditsSettler = pagesCtx?.setEditsSettler;
  const consumePendingNewPage = pagesCtx?.consumePendingNewPage;
  const pinPage = pagesCtx?.pinPage;
  const unpinPage = pagesCtx?.unpinPage;
  const isPinned = !!currentPage && !!pagesCtx?.pinnedIds.has(currentPage.id);
  const { textDirection } = useTheme();
  const [isSaving, setIsSaving] = useState(false);
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(
    () => localStorage.getItem(PAGE_ACTIONS_KEY) === "true",
  );
  const [pageToExport, setPageToExport] = useState<{
    id: string;
    markdown: string;
    title: string;
    isPrivate: boolean;
  } | null>(null);

  // Delay header transitions only when the sidebar needs to animate closed
  const needsSidebarDelay = focusMode && sidebarVisible;
  const isSidebarActive = sidebarVisible && !focusMode;
  const [sourceMode, setSourceMode] = useState(false);
  const [sourceContent, setSourceContent] = useState("");
  const sourceTimeoutRef = useRef<number | null>(null);
  // Set by toggleSourceMode for the layout effect that shows the other side
  const sourceSwitchRef = useRef<{ anchors: Anchors; md: string } | null>(null);
  const saveTimeoutRef = useRef<number | null>(null);
  const isLoadingRef = useRef(false);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  // Renames made by this editor's saves, oldest first
  const renamesRef = useRef<
    { from: string; to: string; changes: Map<string, string> }[]
  >([]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const editorAreaRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<TiptapEditor | null>(null);
  const loadedPageIdRef = useRef<string | null>(null);
  const needsSaveRef = useRef(false);
  // The file changed on disk while the editor had edits not yet saved: saves
  // wait until the user picks a version, or opens another page
  const heldRef = useRef(false);
  const [held, setHeld] = useState(false);
  // Restarts waiting for the user to pick a version
  const heldWaitersRef = useRef<(() => void)[]>([]);
  const hold = useCallback((on: boolean) => {
    heldRef.current = on;
    setHeld(on);
    if (!on) for (const done of heldWaitersRef.current.splice(0)) done();
  }, []);
  const tabs = useOptionalTabs();
  const vault = useOptionalVault();
  // The editor's extensions and listeners are set up once and read these
  const currentPageIdRef = useLatest(currentPage?.id ?? null);
  // Image paths are only converted for pages inside the workspace
  const workspaceRef = useLatest(source.workspace);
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

  // Shows `markdown` in the editor, as plain text if it does not parse
  const showMarkdown = useCallback(
    (editorInstance: TiptapEditor, markdown: string) => {
      const manager = editorInstance.storage.markdown?.manager;
      // Showing a page is not an edit: Undo must not bring back what the
      // editor showed before, an empty page or another page, and save it
      const show = (content: Content) =>
        editorInstance
          .chain()
          .setMeta("addToHistory", false)
          .setContent(content)
          .run();
      try {
        show(manager ? parseMarkdown(manager, markdown) : markdown);
      } catch {
        show(markdown);
      }
    },
    [parseMarkdown],
  );

  // Points links and file paths at new targets in place, so the selection
  // and the nodes around them stay as they are.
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
    isLoadingRef.current = true;
    editorInstance.view.dispatch(tr.setMeta("addToHistory", false));
    isLoadingRef.current = false;
  }, []);

  // A save that renamed the page (its title changed) keeps the editing
  // session on the new id. The backend may also have rewritten links, such
  // as those to the page's own sub-pages: apply them without reloading.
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

  // Saves run one at a time. A save queued while an earlier one renamed the
  // page goes to the new id, with the links that rename rewrote; `content`
  // gets both. Resolves when the save is done.
  const queueSave = useCallback(
    (
      pageId: string,
      content: (id: string, changes: Map<string, string>[]) => string,
    ) => {
      const since = renamesRef.current.length;
      const save = saveChainRef.current.then(async () => {
        let id = pageId;
        const changes: Map<string, string>[] = [];
        for (const rename of renamesRef.current.slice(since)) {
          if (rename.from !== id) continue;
          id = rename.to;
          changes.push(rename.changes);
        }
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
      // A failed save must not stop the ones queued after it
      saveChainRef.current = save.catch(() => undefined);
      return save;
    },
    [savePage, followRename],
  );

  // Queues a save of pending edits (to the page loaded in the editor, not
  // currentPageIdRef, which may have changed). Resolves when every save
  // queued so far is done.
  const flushPendingSave = useCallback(() => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const editorInstance = editorRef.current;
    const pageId = loadedPageIdRef.current;
    if (heldRef.current) {
      needsSaveRef.current = false;
    } else if (needsSaveRef.current && editorInstance && pageId) {
      needsSaveRef.current = false;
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
  }, [queueSave, workspaceRef]);

  const scheduleSave = useCallback(() => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    if (!loadedPageIdRef.current) return;

    needsSaveRef.current = true;
    saveTimeoutRef.current = window.setTimeout(() => {
      void flushPendingSave();
    }, 500);
  }, [flushPendingSave]);

  // Moves flush first, so no save is left to write to a path that moved
  useEffect(() => {
    if (!setPendingSaveFlush) return undefined;
    setPendingSaveFlush(flushPendingSave);
    return () => setPendingSaveFlush(null);
  }, [setPendingSaveFlush, flushPendingSave]);

  // A restart drops held edits, so it waits for the user to pick a version
  useEffect(() => {
    if (!setEditsSettler) return undefined;
    setEditsSettler(async (onHeld) => {
      if (heldRef.current) {
        onHeld();
        await new Promise<void>((done) => heldWaitersRef.current.push(done));
      }
      await flushPendingSave();
    });
    return () => setEditsSettler(null);
  }, [setEditsSettler, flushPendingSave]);

  const popups = useEditorPopups(editorRef);
  const assets = useAssets(editorRef, source.assetWorkspace);

  // A relative link to page `id` at the cursor, which renames rewrite
  const insertPageLink = useCallback((id: string, text: string) => {
    const fromId = loadedPageIdRef.current;
    if (!fromId) return;
    editorRef.current
      ?.chain()
      .focus()
      .insertContent({
        type: "text",
        text,
        marks: [{ type: "link", attrs: { href: pageHref(fromId, id) } }],
      })
      .unsetMark("link")
      .run();
  }, []);

  // A new page inside this one, linked at the cursor. The link goes in
  // before the new page opens in a new tab, so it lands in this page.
  const createSubPage = useCallback(async () => {
    const parentId = loadedPageIdRef.current;
    const ctx = pagesCtxRef.current;
    if (!parentId || !ctx) return;
    await ctx.createSubPage(parentId, (id) => {
      // A title edit saved first may have renamed this page
      if (parentOf(id) !== loadedPageIdRef.current) return;
      insertPageLink(id, leafOf(id));
    });
  }, [pagesCtxRef, insertPageLink]);

  const slash: SlashCommandOptions = {
    onBlockMath: popups.addBlockMath,
    onInlineMath: popups.addInlineMath,
    onFile: () => void assets.pickFile(),
    onImage: () => void assets.pickImage(),
    onSubPage: () => void createSubPage(),
  };

  const extensions = useEditorExtensions({
    slash,
    pages: () => pagesCtxRef.current?.pages ?? [],
    onEditMath: popups.editMath,
    isLoading: () => isLoadingRef.current,
  });

  // Memoized: useEditor compares editorProps by identity, and a new object
  // makes it update the editor view on every render
  const { pasteImage } = assets;
  const editorProps = useMemo<ViewProps>(
    () => ({
      attributes: {
        class:
          "prose prose-lg dark:prose-invert max-w-3xl mx-auto focus:outline-none min-h-full px-6 pt-8 pb-24",
        spellcheck: "true",
        autocorrect: "on",
        autocapitalize: "sentences",
      },
      clipboardTextSerializer: (slice) =>
        clipboardMarkdown(editorRef.current, slice),
      handlePaste: (_view, event) =>
        handlePaste(editorRef.current, event, pasteImage, (markdown) => {
          const manager = editorRef.current?.storage.markdown?.manager;
          return manager ? parseMarkdown(manager, markdown) : null;
        }),
    }),
    [pasteImage, parseMarkdown],
  );

  const editor = useEditor({
    textDirection,
    extensions,
    editorProps,
    onCreate: ({ editor: editorInstance }) => {
      editorRef.current = editorInstance;
    },
    onUpdate: () => {
      if (isLoadingRef.current) return;
      scheduleSave();
    },
    // Prevent flash of unstyled content during initial render
    immediatelyRender: false,
  });

  // Track reloadVersion to detect manual refreshes
  const lastReloadVersionRef = useRef(0);

  const linkTargets = useCallback((): LinkTargets | null => {
    const ctx = pagesCtxRef.current;
    if (!ctx) return null;
    return {
      pages: ctx.pages,
      fromId: currentPageIdRef.current,
      open: (id, inNewTab) => {
        if (inNewTab && tabsRef.current) {
          tabsRef.current.openInNewTab(id);
        } else {
          void ctx.selectPage(id);
        }
      },
    };
  }, [currentPageIdRef, pagesCtxRef, tabsRef]);
  useLinkClicks(editor, linkTargets);

  const find = useFindReplace(editor, currentPage?.id ?? null);

  useEffect(() => {
    if (!currentPage || !editor) {
      return;
    }

    // A rename by our own save already moved loadedPageIdRef (followRename)
    const isSamePage = currentPage.id === loadedPageIdRef.current;

    if (!isSamePage && needsSaveRef.current) {
      void flushPendingSave();
    }
    if (!isSamePage) {
      hold(false);
      setSourceMode(false);
      if (sourceTimeoutRef.current) {
        clearTimeout(sourceTimeoutRef.current);
        sourceTimeoutRef.current = null;
      }
    }

    if (isSamePage) {
      // Load the new version, or Cmd+R: show the file as it is now. Otherwise this is our
      // own save coming back, already in the editor.
      if (reloadVersion !== lastReloadVersionRef.current) {
        lastReloadVersionRef.current = reloadVersion;
        hold(false);
        // A pending source-mode save holds the draft the reload just dropped
        if (sourceTimeoutRef.current) {
          clearTimeout(sourceTimeoutRef.current);
          sourceTimeoutRef.current = null;
        }
        setSourceContent(currentPage.content);
        isLoadingRef.current = true;
        const { from, to } = editor.state.selection;
        showMarkdown(editor, currentPage.content);
        const size = editor.state.doc.content.size;
        editor.commands.setTextSelection({
          from: Math.min(from, size),
          to: Math.min(to, size),
        });
        isLoadingRef.current = false;
      }
      return;
    }

    const isNewPage = loadedPageIdRef.current === null;
    const wasEmpty = !isNewPage && currentPage.content?.trim() === "";
    const loadingPageId = currentPage.id;

    loadedPageIdRef.current = loadingPageId;

    isLoadingRef.current = true;

    // Blur editor before setting content to prevent ghost cursor
    editor.commands.blur();
    showMarkdown(editor, currentPage.content);

    // Scroll to top, or where the tab was left, after content is set (must be
    // after setContent to work reliably)
    const scrollTop = tabsRef.current?.takeScrollRestore(loadingPageId) ?? 0;
    scrollContainerRef.current?.scrollTo(0, scrollTop);

    // The new content's DOM lays out by the next frame: scroll again then,
    // and only then count edits as the user's, so setContent's own follow-up
    // transactions do not save
    requestAnimationFrame(() => {
      if (loadedPageIdRef.current !== loadingPageId) {
        return;
      }

      scrollContainerRef.current?.scrollTo(0, scrollTop);

      isLoadingRef.current = false;

      if (consumePendingNewPage?.(loadingPageId)) {
        if (!focusAndSelectTitle(editor)) {
          editor.commands.focus("start");
        }
        return;
      }

      // For brand new empty pages, focus and select all so user can start typing
      // Skip if the page list has focus (e.g. keyboard navigation with arrow keys)
      if ((isNewPage || wasEmpty) && currentPage.content.trim() === "") {
        if (!pageList.current?.hasFocus()) {
          editor.commands.focus("start");
          editor.commands.selectAll();
        }
      }
      // For existing pages, don't auto-focus - let user click where they want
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
  ]);

  // Scroll to top on mount (e.g., when returning from settings)
  useEffect(() => {
    scrollContainerRef.current?.scrollTo(0, 0);
  }, []);

  // Unmounting saves pending edits in the background
  const flushOnUnmountRef = useLatest(flushPendingSave);
  useEffect(
    () => () => {
      void flushOnUnmountRef.current();
    },
    [flushOnUnmountRef],
  );

  // A private page, or one with private pages in it, asks what to include.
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
      // A preview's id is its file's path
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
          // The print dialog shows its own feedback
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

  // Switching keeps the block at the top of the view and the one with the
  // cursor; the layout effect below shows them once the other side mounts
  const toggleSourceMode = useCallback(() => {
    if (!editor) return;
    const container = scrollContainerRef.current;
    if (!sourceMode) {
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
  }, [editor, sourceMode, sourceContent, getMarkdown, showMarkdown]);

  // Runs after React commits, so the new textarea or EditorContent is mounted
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
    // EditorContent reattaches the ProseMirror view in its own useEffect,
    // which has not run yet during this layout effect
    const frame = requestAnimationFrame(() => {
      if (!editor.view?.dom?.isConnected) return;
      showInEditor(editor, scrollContainerRef.current, switched.anchors);
    });
    return () => cancelAnimationFrame(frame);
  }, [sourceMode, editor]);

  const findBarRef = useRef<HTMLDivElement>(null);
  const openFind = find.open;
  const openLink = popups.openLink;
  const handle = useMemo((): EditorHandle | null => {
    if (!editor || !currentPage) return null;
    return {
      // Not commands.focus(): it waits a frame, and a menu opened in that frame would lose focus.
      focus: () => {
        if (editor.view?.dom?.isConnected) editor.view.focus();
      },
      contains: (node) => editor.view.dom.contains(node),
      inFindBar: (node) => !!findBarRef.current?.contains(node),
      find: openFind,
      openLink,
      toggleSourceMode,
      openExportMenu: () => setCopyMenuOpen(true),
      runExport,
    };
  }, [editor, currentPage, openFind, openLink, toggleSourceMode, runExport]);
  useEffect(
    () => (handle ? editorHandle.provide(handle) : undefined),
    [handle],
  );

  const handleSourceChange = useCallback(
    (value: string) => {
      setSourceContent(value);
      if (sourceTimeoutRef.current) {
        clearTimeout(sourceTimeoutRef.current);
      }
      sourceTimeoutRef.current = window.setTimeout(() => {
        sourceTimeoutRef.current = null;
        const pageId = loadedPageIdRef.current;
        if (pageId && !heldRef.current) void queueSave(pageId, () => value);
      }, 300);
    },
    [queueSave],
  );

  // A file changed on disk: reload it unless the editor has unsaved edits,
  // which then wait for the user to pick a version
  useEffect(() => {
    if (!hasExternalChanges) return;
    if (needsSaveRef.current || sourceTimeoutRef.current !== null) {
      hold(true);
    } else {
      void reloadCurrentPage();
    }
  }, [hasExternalChanges, reloadCurrentPage, hold]);

  const overwriteExternalChanges = useCallback(() => {
    hold(false);
    const pageId = loadedPageIdRef.current;
    if (sourceMode) {
      if (pageId) void queueSave(pageId, () => sourceContent);
    } else {
      needsSaveRef.current = true;
      void flushPendingSave();
    }
  }, [sourceMode, sourceContent, queueSave, flushPendingSave, hold]);

  if (!currentPage) {
    // Still loading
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

  return (
    <div className="flex-1 flex flex-col bg-bg overflow-hidden">
      <div
        className={cn(
          "h-11 shrink-0 flex items-center justify-between px-3",
          // Clears the window dots and the sidebar toggle App pins beside them
          !isSidebarActive && !mobile && (isWindows ? "pl-11" : "pl-28"),
          // An Android app bar
          mobile && "h-14 px-1",
        )}
        data-tauri-drag-region
      >
        <div
          className={`flex-1 h-full flex items-center gap-1 min-w-0 mr-2 transition-opacity duration-400 ${needsSidebarDelay ? "delay-200" : ""} ${focusMode ? "opacity-0 pointer-events-none" : "opacity-100"}`}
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
          className={`titlebar-no-drag flex items-center gap-px shrink-0 transition-opacity duration-400 ${needsSidebarDelay ? "delay-200" : ""} ${focusMode ? "opacity-0 pointer-events-none" : "opacity-100"}`}
        >
          {hasExternalChanges ? null : mobile ? null : isSaving ? (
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
          {/* The phone layout puts its own buttons here instead */}
          {!mobile && (
            <>
              {/* The copy and export shortcut unfolds the row while its menu is open */}
              <div
                className="page-actions"
                data-folded={actionsOpen || copyMenuOpen ? undefined : ""}
              >
                <div>
                  {currentPage && pinPage && unpinPage && (
                    <Tooltip content={isPinned ? "Unpin page" : "Pin page"}>
                      <IconButton
                        onClick={async () => {
                          if (isPinned) {
                            if (await unpinPage(currentPage.id)) {
                              toast.success("Page unpinned");
                            }
                          } else if (await pinPage(currentPage.id)) {
                            toast.success("Page pinned");
                          }
                        }}
                      >
                        <PinIcon
                          className={cn(
                            "w-5 h-5 stroke-[1.3]",
                            isPinned && "fill-current",
                          )}
                        />
                      </IconButton>
                    </Tooltip>
                  )}
                  {currentPage && (
                    <Tooltip
                      content={`Find in page (${shortcutHint("findInPage")})`}
                    >
                      <IconButton onClick={() => find.open(false)}>
                        <SearchIcon className="w-4.25 h-4.25 stroke-[1.6]" />
                      </IconButton>
                    </Tooltip>
                  )}
                  {currentPage && (
                    <Tooltip
                      content={
                        sourceMode
                          ? `View formatted (${shortcutHint("sourceMode")})`
                          : `View Markdown source (${shortcutHint("sourceMode")})`
                      }
                    >
                      <IconButton onClick={toggleSourceMode}>
                        {sourceMode ? (
                          <MarkdownOffIcon className="w-4.75 h-4.75 stroke-[1.4]" />
                        ) : (
                          <MarkdownIcon className="w-4.75 h-4.75 stroke-[1.4]" />
                        )}
                      </IconButton>
                    </Tooltip>
                  )}
                  {currentPage && !previewMode && (
                    <PageInfoPanel
                      key={currentPage.id}
                      pageId={currentPage.id}
                      modified={currentPage.modified}
                      getText={() =>
                        sourceMode
                          ? plainTextFromMarkdown(sourceContent)
                          : (editor?.getText({ blockSeparator: "\n" }) ?? "")
                      }
                    />
                  )}
                  <DropdownMenu.Root
                    open={copyMenuOpen}
                    onOpenChange={setCopyMenuOpen}
                  >
                    <Tooltip
                      content={`${shortcutDescription("copyExportMenu")} (${shortcutHint("copyExportMenu")})`}
                    >
                      <DropdownMenu.Trigger asChild>
                        <IconButton
                          aria-label={shortcutDescription("copyExportMenu")}
                        >
                          <ShareIcon className="w-4.25 h-4.25 stroke-[1.6]" />
                        </IconButton>
                      </DropdownMenu.Trigger>
                    </Tooltip>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content
                        className="min-w-35 bg-bg border border-border rounded-md shadow-lg py-1 z-50"
                        sideOffset={5}
                        align="end"
                        onCloseAutoFocus={(e) => {
                          // Prevent focus returning to trigger button
                          e.preventDefault();
                        }}
                        onKeyDown={(e) => {
                          // Stop arrow keys from bubbling to page list navigation
                          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                            e.stopPropagation();
                          }
                        }}
                      >
                        {PAGE_EXPORT_IDS.map((id) => {
                          const { label, Icon, separated, workspaceOnly } =
                            PAGE_EXPORTS[id];
                          if (workspaceOnly && previewMode) return null;
                          return (
                            <Fragment key={id}>
                              {separated && (
                                <DropdownMenu.Separator
                                  className={menuSeparatorClass}
                                />
                              )}
                              <DropdownMenu.Item
                                className={menuItemClass}
                                onSelect={() => void runExport(id)}
                              >
                                <Icon className="w-4 h-4 stroke-[1.6]" />
                                {label}
                              </DropdownMenu.Item>
                            </Fragment>
                          );
                        })}
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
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
            </>
          )}
          {mobile?.renderHeaderEnd({ sourceMode })}
          {onAddToWorkspace && (
            <Tooltip content="Add to workspace">
              <IconButton
                onClick={onAddToWorkspace}
                aria-label="Add to workspace"
                disabled={addToWorkspaceDisabled}
              >
                {addToWorkspaceDisabled ? (
                  <SpinnerIcon className="w-4.25 h-4.25 animate-spin" />
                ) : (
                  <FolderPlusIcon className="w-4.25 h-4.25 stroke-[1.6]" />
                )}
              </IconButton>
            </Tooltip>
          )}
        </div>
      </div>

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
                wrap="off"
                dir={textDirection}
                className="w-full h-full bg-transparent text-text focus:outline-none resize-none px-6 pt-8 pb-24 mx-auto block"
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
              <div
                ref={editorAreaRef}
                className="h-full relative"
                onContextMenu={(e) => {
                  // A phone's long-press fires this after selecting a word,
                  // and the menu would collapse that selection
                  if (editor && !mobile) void showTableMenu(editor, e);
                }}
              >
                {/* A URL or code in a table cell may break anywhere, so it
                    cannot push the other columns out of view; words still
                    keep whole and a table of many columns scrolls */}
                <EditorContent
                  editor={editor}
                  className="h-full text-text [&_:is(td,th)_:is(a,code)]:[overflow-wrap:anywhere]"
                />
                {editor &&
                  (mobile ? (
                    // In place of the block handle, a touch on which moved
                    // blocks on a phone, and of the selection toolbar
                    <MobileToolbar
                      editor={editor}
                      slash={slash}
                      onLink={popups.openLink}
                      onImage={pasteImage}
                      onLinkPage={(page) => insertPageLink(page.id, page.title)}
                    />
                  ) : (
                    <>
                      <BlockHandle
                        editor={editor}
                        containerRef={editorAreaRef}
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
