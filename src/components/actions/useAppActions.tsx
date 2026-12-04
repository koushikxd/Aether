import { toast } from "sonner";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { usePages } from "../../context/PagesContext";
import { useTabs } from "../../context/TabsContext";
import { useTheme } from "../../context/ThemeContext";
import { useVault } from "../../context/VaultContext";
import type { PageNavigation } from "../../context/usePageNavigation";
import { errorMessage } from "../../lib/errors";
import { ZOOM } from "../../lib/settings";
import type { AiProvider } from "../../services/ai";
import { openInFileManager } from "../../services/system";
import type { ThemeSettings } from "../../types/page";
import { AI_PROVIDERS, useAvailableAiProviders } from "../ai/providers";
import { editorHandle } from "../editor/editorHandle";
import { PAGE_EXPORT_IDS, PAGE_EXPORTS } from "../editor/pageExport";
import { useQuickGit } from "../git/useQuickGit";
import { confirmDeletePages } from "../pages/DeletePagesDialog";
import { pageList } from "../pages/pageList";
import { openMovePicker } from "../pages/MovePageDialog";
import { settingsSearch, settingsTabs } from "../settings/tabs";
import {
  AddPageIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CopyIcon,
  FileExportIcon,
  FolderIcon,
  GitCommitIcon,
  KeyboardIcon,
  MarkdownIcon,
  PageIcon,
  PencilIcon,
  PinIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
  SwatchIcon,
  TrashIcon,
  ZenIcon,
} from "../icons";
import {
  named,
  SUB_VIEWS,
  type AppAction,
  type KeyTarget,
  type SubView,
} from "./actions";

/** App's own state that actions read and change. */
export interface AppUi {
  navigation: PageNavigation;
  paletteOpen: boolean;
  openPalette: () => void;
  openPaletteIn: (view: SubView, newTab?: boolean) => void;
  inSettings: boolean;
  toggleSettings: () => void;
  closeSettings: () => void;
  toggleSidebar: () => void;
  focusMode: boolean;
  toggleFocusMode: () => void;
  openShortcuts: () => void;
  openAiModal: (provider: AiProvider) => void;
}

export type AppActions = Record<string, AppAction>;

const icon = (Icon: typeof AddPageIcon) => (
  <Icon className="w-4.5 h-4.5 stroke-[1.5]" />
);

// Find takes its key in the page, in the find bar, and outside text fields,
// but not in the sidebar
const findTakesKey = (at: KeyTarget) =>
  !at.inSidebar && (!at.inInput || at.inEditor || at.inFindBar);

/**
 * The editor's commands, for the main window and preview windows alike.
 * Their command menu rows show only while a page is open.
 */
export function editorActions(hasPage: boolean): AppActions {
  const exports = Object.fromEntries(
    PAGE_EXPORT_IDS.map((id): [string, AppAction] => {
      const { label, Icon } = PAGE_EXPORTS[id];
      return [
        id,
        {
          label,
          icon: icon(Icon),
          view: "copy",
          enabled: hasPage,
          ...(id === "print" && { shortcut: "print" }),
          run: () => editorHandle.current?.runExport(id) ?? false,
        },
      ];
    }),
  );
  return {
    sourceMode: {
      ...named("sourceMode"),
      icon: icon(MarkdownIcon),
      scope: "main",
      enabled: hasPage,
      run: () => editorHandle.current?.toggleSourceMode(),
    },
    findInPage: {
      shortcut: "findInPage",
      scope: "main",
      takesKey: findTakesKey,
      run: () => editorHandle.current?.find(false),
    },
    replaceInPage: {
      shortcut: "replaceInPage",
      scope: "main",
      takesKey: findTakesKey,
      run: () => editorHandle.current?.find(true),
    },
    addLink: {
      shortcut: "addLink",
      scope: "main",
      takesKey: (at) => at.inEditor,
      run: () => editorHandle.current?.openLink(),
    },
    copyExportMenu: {
      shortcut: "copyExportMenu",
      scope: "main",
      run: () => editorHandle.current?.openExportMenu(),
    },
    ...exports,
  };
}

/**
 * Every command of the main window. App's key handler runs their shortcuts,
 * the command menu lists those with a label, in this order, and the
 * shortcut lists show their keys.
 */
export function useAppActions(ui: AppUi): AppActions {
  const {
    pages,
    selectedPageId,
    currentPage,
    selectPage,
    createPage,
    createSubPage,
    duplicatePage,
    reloadCurrentPage,
    pinnedIds,
    pinPage,
    unpinPage,
    workspace,
  } = usePages();
  const tabs = useTabs();
  const { setInterfaceZoom, setTheme } = useTheme();
  const { canCommit, canSync, quickCommit, syncNow } = useQuickGit();
  const { isPrivate } = useVault();
  const { goBack, goForward, parentPageId } = ui.navigation;
  const pageId = selectedPageId;
  const hasPage = !!currentPage;
  // AI tools send the page to a model, and private text stays on the device
  const aiEditable = hasPage && !isPrivate(currentPage.id);
  const aiProviders = useAvailableAiProviders(ui.paletteOpen && aiEditable);

  const zoom = (change: (zoom: number) => number) => {
    const next = setInterfaceZoom(change);
    toast(`Zoom ${Math.round(next * 100)}%`, { id: "zoom", duration: 1500 });
  };
  // The command menu keeps Cmd+1-9 for its rows
  const notInMenu = () => !ui.paletteOpen;
  const isPinned = !!pageId && pinnedIds.has(pageId);

  const aiActions = Object.fromEntries(
    aiProviders.map((provider): [string, AppAction] => {
      const { name, Icon } = AI_PROVIDERS[provider];
      return [
        `ai-${provider}`,
        {
          label: name,
          icon: <Icon className="w-4.5 h-4.5 fill-text-muted" />,
          view: "ai",
          run: () => ui.openAiModal(provider),
        },
      ];
    }),
  );

  const themeActions = Object.fromEntries(
    (["light", "dark", "system"] as const).map(
      (mode: ThemeSettings["mode"]): [string, AppAction] => [
        `theme-${mode}`,
        {
          label: mode.charAt(0).toUpperCase() + mode.slice(1),
          icon: icon(SwatchIcon),
          view: "theme",
          run: () => setTheme(mode),
        },
      ],
    ),
  );

  const { sourceMode, ...editor } = editorActions(hasPage);

  return {
    searchPages: {
      ...named("searchPages"),
      icon: icon(SearchIcon),
      opens: "search",
      run: () => ui.openPaletteIn("search"),
    },
    recentPages: {
      ...named("recentPages"),
      icon: icon(PageIcon),
      opens: "recent",
      run: () => ui.openPaletteIn("recent"),
    },
    newPage: {
      ...named("newPage"),
      icon: icon(AddPageIcon),
      run: () => {
        ui.closeSettings();
        void createPage();
      },
    },
    newSubPage: {
      ...named("newSubPage"),
      icon: icon(AddPageIcon),
      enabled: !!pageId,
      run: () => {
        if (!pageId) return;
        ui.closeSettings();
        void createSubPage(pageId);
      },
    },
    goBack: {
      ...named("goBack"),
      icon: icon(ArrowLeftIcon),
      enabled: !!goBack,
      run: () => {
        ui.closeSettings();
        goBack?.();
      },
    },
    goForward: {
      ...named("goForward"),
      icon: icon(ArrowRightIcon),
      enabled: !!goForward,
      run: () => {
        ui.closeSettings();
        goForward?.();
      },
    },
    goToParent: {
      ...named("goToParent"),
      icon: icon(ArrowUpIcon),
      enabled: !!parentPageId,
      run: () => {
        if (!parentPageId) return;
        ui.closeSettings();
        void selectPage(parentPageId);
      },
    },
    pinPage: {
      label: isPinned ? "Unpin page" : "Pin page",
      icon: <PinIcon className="w-5 h-5 stroke-[1.3]" />,
      enabled: hasPage,
      run: () => {
        if (!pageId) return false;
        return isPinned ? unpinPage(pageId) : pinPage(pageId);
      },
    },
    editWithAi: {
      label: SUB_VIEWS.ai,
      icon: icon(PencilIcon),
      opens: "ai",
      enabled: aiEditable && aiProviders.length > 0,
      run: () => ui.openPaletteIn("ai"),
    },
    ...aiActions,
    // In the editor, Cmd+D duplicates the block
    duplicatePage: {
      ...named("duplicatePage"),
      icon: icon(CopyIcon),
      takesKey: (at) => !at.inEditor && !at.inInput && !!pageId,
      enabled: !!pageId,
      run: () => {
        if (!pageId) return;
        ui.closeSettings();
        void duplicatePage(pageId);
      },
    },
    movePage: {
      label: "Move to...",
      icon: icon(ArrowRightIcon),
      enabled: !!pageId,
      run: () => {
        if (pageId) openMovePicker([pageId]);
      },
    },
    // From the page list, or from the editor of an empty page
    deletePage: {
      ...named("deletePage"),
      icon: icon(TrashIcon),
      takesKey: (at) =>
        !!pageId && !at.inInput && (!at.inEditor || at.editorEmpty),
      enabled: !!pageId,
      run: () => {
        if (pageId) void confirmDeletePages([pageId]);
      },
    },
    copyExport: {
      label: SUB_VIEWS.copy,
      icon: icon(FileExportIcon),
      opens: "copy",
      enabled: hasPage,
      run: () => ui.openPaletteIn("copy"),
    },
    ...editor,
    gitCommit: {
      label: "Git: Quick commit",
      icon: icon(GitCommitIcon),
      enabled: canCommit,
      run: quickCommit,
    },
    gitSync: {
      label: "Git: Sync (pull and push)",
      icon: icon(RefreshCwIcon),
      enabled: canSync,
      run: syncNow,
    },
    focusMode: {
      label: ui.focusMode ? "Exit focus mode" : "Enter focus mode",
      icon: icon(ZenIcon),
      shortcut: "focusMode",
      scope: "main",
      run: ui.toggleFocusMode,
    },
    exitFocusMode: {
      shortcut: "exitFocusMode",
      scope: "main",
      takesKey: (at) => ui.focusMode && !at.inEditor,
      run: ui.toggleFocusMode,
    },
    sourceMode,
    openWorkspaceFolder: {
      label: "Open workspace folder",
      icon: icon(FolderIcon),
      enabled: !!workspace,
      run: async () => {
        if (!workspace) return false;
        try {
          await openInFileManager(workspace);
          return true;
        } catch (error) {
          toast.error(
            errorMessage(
              error,
              "Could not open the workspace folder. Check that it still exists.",
            ),
          );
          return false;
        }
      },
    },
    shortcuts: {
      ...named("shortcuts"),
      icon: icon(KeyboardIcon),
      run: ui.openShortcuts,
    },
    settings: {
      ...named("settings"),
      icon: icon(SettingsIcon),
      scope: "always",
      run: ui.toggleSettings,
    },
    theme: {
      label: SUB_VIEWS.theme,
      icon: icon(SwatchIcon),
      opens: "theme",
      run: () => ui.openPaletteIn("theme"),
    },
    ...themeActions,

    settingsTab: {
      shortcut: "settingsTab",
      scope: "always",
      takesKey: (at) => at.inSettings,
      run: (event) => {
        if (event) settingsTabs.current?.(Number(event.key) - 1);
      },
    },
    searchSettings: {
      shortcut: "searchSettings",
      scope: "always",
      takesKey: (at) => at.inSettings && !at.inInput,
      run: () => settingsSearch.current?.(),
    },
    zoomIn: {
      shortcut: "zoomIn",
      scope: "always",
      run: () => zoom((z) => z + ZOOM.step),
    },
    zoomOut: {
      shortcut: "zoomOut",
      scope: "always",
      run: () => zoom((z) => z - ZOOM.step),
    },
    zoomReset: {
      shortcut: "zoomReset",
      scope: "always",
      run: () => zoom(() => ZOOM.default),
    },
    commandMenu: {
      shortcut: "commandMenu",
      scope: "always",
      run: ui.openPalette,
    },
    // With no tab open, or in Settings, Cmd+W closes the window
    closeTab: {
      shortcut: "closeTab",
      scope: "always",
      run: () => {
        if (ui.inSettings || !tabs.closeActiveTab()) {
          getCurrentWindow().close().catch(console.error);
        }
      },
    },
    nextTab: {
      shortcut: "nextTab",
      scope: "main",
      takesKey: notInMenu,
      run: () => tabs.cycleTab(1),
    },
    previousTab: {
      shortcut: "previousTab",
      scope: "main",
      takesKey: notInMenu,
      run: () => tabs.cycleTab(-1),
    },
    goToTab: {
      shortcut: "goToTab",
      scope: "main",
      takesKey: notInMenu,
      run: (event) => {
        if (event) tabs.activateIndex(Number(event.key) - 1);
      },
    },
    lastTab: {
      shortcut: "lastTab",
      scope: "main",
      takesKey: notInMenu,
      run: () => tabs.activateIndex(-1),
    },
    reopenTab: {
      shortcut: "reopenTab",
      scope: "main",
      takesKey: notInMenu,
      run: tabs.reopenClosedTab,
    },
    newTab: {
      shortcut: "newTab",
      scope: "main",
      takesKey: notInMenu,
      run: () => ui.openPaletteIn("search", true),
    },
    toggleSidebar: { shortcut: "toggleSidebar", run: ui.toggleSidebar },
    reloadPage: { shortcut: "reloadPage", run: () => void reloadCurrentPage() },
    // Up and Down in the tree, and outside text, walk the tree's rows
    stepPages: {
      shortcut: "stepPages",
      takesKey: (at) =>
        pages.length > 0 && ((!at.inEditor && !at.inInput) || at.editorEmpty),
      run: (event) =>
        pageList.current?.step(event?.key === "ArrowDown" ? 1 : -1),
    },
    focusEditor: {
      shortcut: "focusEditor",
      takesKey: (at) => !!pageId && !at.inEditor && !at.inInput,
      run: () => editorHandle.current?.focus(),
    },
    backToPageList: {
      shortcut: "backToPageList",
      takesKey: (at) => at.inEditor,
      run: (event) => {
        if (event?.target instanceof HTMLElement) event.target.blur();
        pageList.current?.focus();
      },
    },
    leavePageList: {
      shortcut: "leavePageList",
      takesKey: (at) => at.inPageList,
      run: () => pageList.current?.blur(),
    },
    // Tab moves focus nowhere in the main view. TipTap indents with it
    // before the event gets here.
    tab: { shortcut: "tab", run: () => undefined },
  };
}
