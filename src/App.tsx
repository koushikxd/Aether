import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { toast } from "sonner";
import { PagesProvider, usePages } from "./context/PagesContext";
import { ThemeProvider } from "./context/ThemeContext";
import { SettingsProvider } from "./context/SettingsContext";
import { GitProvider, useGit } from "./context/GitContext";
import { VaultProvider } from "./context/VaultContext";
import { IconButton, TooltipProvider } from "./components/ui";
import { Toaster } from "./components/layout/Toaster";
import { Sidebar } from "./components/layout/Sidebar";
import { SidebarResizeHandle } from "./components/layout/SidebarResizeHandle";
import { SIDEBAR_WIDTH_PX } from "./lib/settings";
import { Editor } from "./components/editor/Editor";
import { editorHandle } from "./components/editor/editorHandle";
import { Home } from "./components/layout/Home";
import { WorkspacePicker } from "./components/layout/WorkspacePicker";
import { CommandPalette } from "./components/command-palette/CommandPalette";
import { SettingsPage } from "./components/settings/SettingsPage";
import { PanelLeftIcon } from "./components/icons";
import { Initializing } from "./components/layout/Initializing";
import { MobileApp } from "./components/mobile/MobileApp";
import { useMobileShell } from "./components/mobile/useMobileShell";
import { AI_PROVIDERS } from "./components/ai/providers";
import { AiEditModal } from "./components/ai/AiEditModal";
import { AiResponseToast } from "./components/ai/AiResponseToast";
import { KeyboardShortcutsModal } from "./components/shortcuts/KeyboardShortcutsModal";
import { MovePageDialog } from "./components/pages/MovePageDialog";
import { DeletePagesDialog } from "./components/pages/DeletePagesDialog";
import { MergeEditor } from "./components/git/MergeEditor";
import { VaultDialogs } from "./components/vault/KeyDialogs";
import { useAppActions } from "./components/actions/useAppActions";
import type { SubView } from "./components/actions/actions";
import { useShortcutKeys } from "./components/actions/useShortcutKeys";
import { pageList } from "./components/pages/pageList";
import { PreviewApp } from "./components/preview/PreviewApp";
import { showUpdateToast } from "./components/settings/UpdateToast";
import { showApkUpdateToast } from "./components/mobile/apkUpdate";
import * as aiService from "./services/ai";
import type { AiProvider } from "./services/ai";
import { errorMessage } from "./lib/errors";
import { isAndroid, isMac, isWindows } from "./lib/platform";
import { shortcutHint } from "./lib/shortcuts";
import { usePageNavigation } from "./context/usePageNavigation";
import { TabsProvider } from "./context/TabsContext";

// The backend opens a single file in its own window as `?mode=preview&file=`.
function getWindowMode(): {
  isPreview: boolean;
  previewFile: string | null;
} {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get("mode");
  const file = params.get("file");
  return {
    isPreview: mode === "preview" && !!file,
    previewFile: file,
  };
}

type ViewState = "main" | "settings";

function AppContent() {
  const {
    workspace,
    isLoading,
    selectedPageId,
    reloadCurrentPage,
    currentPage,
  } = usePages();
  const { conflicts, finishMerge, abortMerge } = useGit();
  const navigation = usePageNavigation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteView, setPaletteView] = useState<SubView>();
  // Cmd+T: the page picked in the palette opens in a new tab
  const [paletteNewTab, setPaletteNewTab] = useState(false);
  // Bumped to remount an open palette in the requested sub-view
  const [paletteKey, setPaletteKey] = useState(0);
  const openPaletteIn = useCallback((subView: SubView, newTab = false) => {
    setPaletteView(subView);
    setPaletteNewTab(newTab);
    setPaletteKey((k) => k + 1);
    setPaletteOpen(true);
  }, []);
  const openSearch = useCallback(
    () => openPaletteIn("search"),
    [openPaletteIn],
  );
  const openNewTab = useCallback(
    () => openPaletteIn("search", true),
    [openPaletteIn],
  );
  const [view, setView] = useState<ViewState>("main");
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aiEditing, setAiEditing] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiProvider>("claude");
  const sidebarRef = useRef<HTMLDivElement>(null);

  const toggleSidebar = useCallback(() => {
    setSidebarVisible((prev) => !prev);
  }, []);

  const toggleFocusMode = useCallback(() => {
    setFocusMode((prev) => {
      if (!prev && !selectedPageId) return prev;
      if (prev) {
        setSidebarVisible(true);
      }
      return !prev;
    });
  }, [selectedPageId]);

  const toggleSettings = useCallback(() => {
    setView((prev) => (prev === "settings" ? "main" : "settings"));
  }, []);

  const closeSettings = useCallback(() => {
    setView("main");
  }, []);

  const handleBackToPalette = useCallback(() => {
    setAiModalOpen(false);
    setPaletteOpen(true);
  }, []);

  const handleAiEdit = useCallback(
    async (prompt: string, ollamaModel: string) => {
      if (!currentPage) {
        toast.error("Open a page, then choose Edit with AI.");
        return;
      }

      setAiEditing(true);

      try {
        const result = await aiService.executeAiEdit(
          aiProvider,
          currentPage.path,
          prompt,
          ollamaModel,
        );

        await reloadCurrentPage();

        if (result.success) {
          setAiModalOpen(false);

          toast(
            <AiResponseToast output={result.output} provider={aiProvider} />,
            {
              duration: Infinity,
              closeButton: true,
              className: "!min-w-[450px] !max-w-[600px]",
            },
          );
        } else {
          toast.error(
            <div className="space-y-1">
              <div className="font-medium">AI edit failed</div>
              <div className="text-xs">
                {result.error ||
                  `${AI_PROVIDERS[aiProvider].agent} stopped without an error message. Run it in a terminal to check it works, then try again.`}
              </div>
            </div>,
            { duration: Infinity, closeButton: true },
          );
        }
      } catch (error) {
        toast.error(
          errorMessage(error, "Could not run the AI edit. Try again."),
        );
      } finally {
        setAiEditing(false);
      }
    },
    [aiProvider, currentPage, reloadCurrentPage],
  );

  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const openAiModal = useCallback((provider: AiProvider) => {
    setAiProvider(provider);
    setAiModalOpen(true);
  }, []);
  const actions = useAppActions({
    navigation,
    paletteOpen,
    openPalette,
    openPaletteIn,
    inSettings: view === "settings",
    toggleSettings,
    closeSettings,
    toggleSidebar,
    focusMode,
    toggleFocusMode,
    openShortcuts,
    openAiModal,
  });
  useShortcutKeys(actions, {
    inSettings: view === "settings",
    sidebar: sidebarRef,
    pageEmpty: () => currentPage?.content.trim() === "",
  });

  // The webview's own menu shows only in text, where it has Copy and Paste
  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const isInput =
        target.tagName === "INPUT" || target.tagName === "TEXTAREA";
      if (
        !isInput &&
        !editorHandle.current?.contains(target) &&
        !pageList.current?.contains(target)
      ) {
        e.preventDefault();
      }
    };
    window.addEventListener("contextmenu", handleContextMenu);
    return () => window.removeEventListener("contextmenu", handleContextMenu);
  }, []);

  const handleClosePalette = useCallback(() => {
    setPaletteOpen(false);
    setPaletteView(undefined);
    setPaletteNewTab(false);
    editorHandle.current?.focus();
  }, []);

  if (isLoading) {
    return <Initializing />;
  }

  if (!workspace) {
    return <WorkspacePicker />;
  }

  return (
    <>
      <div className="h-full min-h-0 flex bg-bg text-text overflow-hidden">
        {view === "settings" ? (
          <SettingsPage onBack={closeSettings} />
        ) : (
          <>
            <div
              ref={sidebarRef}
              data-sidebar
              style={{
                width:
                  !sidebarVisible || focusMode
                    ? 0
                    : `var(--sidebar-width, ${SIDEBAR_WIDTH_PX.default}px)`,
              }}
              className={`relative transition-all duration-500 ease-out overflow-hidden ${!sidebarVisible || focusMode ? "opacity-0 -translate-x-4 pointer-events-none" : "opacity-100 translate-x-0"}`}
            >
              <Sidebar
                onOpenSettings={toggleSettings}
                onOpenSearch={openSearch}
              />
              {sidebarVisible && !focusMode && <SidebarResizeHandle />}
            </div>
            {!focusMode && (
              // Pinned so it stays beside the window dots whether the sidebar is open or not
              <IconButton
                onClick={toggleSidebar}
                title={`${sidebarVisible ? "Hide" : "Show"} sidebar`}
                shortcut={shortcutHint("toggleSidebar")}
                className={`titlebar-no-drag fixed top-2 z-30 ${isWindows ? "left-2" : "left-19"}`}
              >
                <PanelLeftIcon className="w-4.5 h-4.5 stroke-[1.5]" />
              </IconButton>
            )}
            {selectedPageId ? (
              <Editor
                sidebarVisible={sidebarVisible}
                focusMode={focusMode}
                onNewTab={openNewTab}
              />
            ) : (
              <Home onOpenSearch={openSearch} />
            )}
          </>
        )}
      </div>

      {(paletteOpen || aiModalOpen) && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40 animate-fade-in"
          aria-hidden="true"
          onClick={() => {
            if (paletteOpen) handleClosePalette();
            if (aiModalOpen) setAiModalOpen(false);
          }}
        />
      )}

      <MovePageDialog />
      <DeletePagesDialog />
      <KeyboardShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      <CommandPalette
        key={paletteKey}
        open={paletteOpen}
        initialView={paletteView}
        newTab={paletteNewTab}
        navigation={navigation}
        actions={actions}
        onClose={handleClosePalette}
        onOpenPage={closeSettings}
      />
      <AiEditModal
        open={aiModalOpen}
        provider={aiProvider}
        onBack={handleBackToPalette}
        onExecute={handleAiEdit}
        isExecuting={aiEditing}
      />
      {conflicts.length > 0 && (
        <MergeEditor
          files={conflicts}
          onFinish={finishMerge}
          onCancel={abortMerge}
        />
      )}
      <VaultDialogs />

      {aiEditing && (
        <div className="fixed inset-0 bg-bg/50 backdrop-blur-sm z-50 flex items-center justify-center">
          <AiBusy provider={aiProvider} />
        </div>
      )}
    </>
  );
}

function AiBusy({ provider }: { provider: AiProvider }) {
  const { Icon, agent, busyClass } = AI_PROVIDERS[provider];
  return (
    <div className="flex items-center gap-2">
      <Icon className={`w-4.5 h-4.5 fill-text-muted ${busyClass}`} />
      <div className="text-sm font-medium text-text">
        {agent} is editing your page...
      </div>
    </div>
  );
}

function App() {
  const { isPreview, previewFile } = useMemo(() => getWindowMode(), []);
  const mobile = useMobileShell();

  useEffect(() => {
    const os = isMac ? "mac" : isWindows ? "windows" : "linux";
    document.documentElement.classList.add(`platform-${os}`);
  }, []);

  useEffect(() => {
    if (isPreview) return undefined;
    const timer = setTimeout(
      () => (isAndroid ? showApkUpdateToast() : showUpdateToast()),
      3000,
    );
    return () => clearTimeout(timer);
  }, [isPreview]);

  if (isPreview && previewFile) {
    return (
      <SettingsProvider>
        <ThemeProvider>
          <Toaster />
          <TooltipProvider>
            <PreviewApp filePath={decodeURIComponent(previewFile)} />
          </TooltipProvider>
        </ThemeProvider>
      </SettingsProvider>
    );
  }

  return (
    <SettingsProvider>
      <ThemeProvider>
        <Toaster />
        <TooltipProvider>
          <PagesProvider>
            <GitProvider>
              <VaultProvider>
                {mobile ? (
                  <MobileApp />
                ) : (
                  <TabsProvider>
                    <AppContent />
                  </TabsProvider>
                )}
              </VaultProvider>
            </GitProvider>
          </PagesProvider>
        </TooltipProvider>
      </ThemeProvider>
    </SettingsProvider>
  );
}

export default App;
