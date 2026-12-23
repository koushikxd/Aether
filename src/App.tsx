import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { PagesProvider, usePages } from "./context/PagesContext";
import { ThemeProvider } from "./context/ThemeContext";
import { SettingsProvider, useSettings } from "./context/SettingsContext";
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
import { SettingsDialog } from "./components/settings/SettingsDialog";
import { PanelLeftIcon } from "./components/icons";
import { Initializing } from "./components/layout/Initializing";
import { MobileApp } from "./components/mobile/MobileApp";
import { useMobileShell } from "./components/mobile/useMobileShell";
import { AiEdit } from "./components/ai/AiEdit";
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
import { checkForUpdatesInBackground } from "./components/settings/UpdateToast";
import { showApkUpdateToast } from "./components/mobile/apkUpdate";
import { isAndroid, isMac, isWindows } from "./lib/platform";
import { shortcutHint } from "./lib/shortcuts";
import { usePageNavigation } from "./context/usePageNavigation";
import { TabsProvider } from "./context/TabsContext";
import { isTextField } from "./lib/utils";
import { useProvideHandle } from "./lib/handle";
import { revealInSidebar } from "./components/pages/revealInSidebar";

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
  const { workspace, isLoading, selectedPageId, currentPage } = usePages();
  const { conflicts, finishMerge, abortMerge } = useGit();
  const navigation = usePageNavigation();
  const [view, setView] = useState<ViewState>("main");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteView, setPaletteView] = useState<SubView>();
  const [paletteNewTab, setPaletteNewTab] = useState(false);
  const [paletteKey, setPaletteKey] = useState(0);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const openPaletteIn = useCallback(
    (subView: SubView) => {
      setPaletteView(subView);
      setPaletteKey((k) => k + 1);
      openPalette();
    },
    [openPalette],
  );
  const openPaletteForNewTab = useCallback(() => {
    setPaletteNewTab(true);
    openPalette();
  }, [openPalette]);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);

  const toggleSidebar = useCallback(() => {
    setSidebarVisible((prev) => !prev);
  }, []);

  const reveal = useCallback((id: string) => {
    setFocusMode(false);
    setSidebarVisible(true);
    pageList.current?.reveal(id, { scroll: true, flash: "always" });
  }, []);
  useProvideHandle(revealInSidebar, reveal);

  const { syncSidebar } = useSettings().settings;
  const sidebarShown = sidebarVisible && !focusMode;
  useEffect(() => {
    if (syncSidebar && selectedPageId) {
      pageList.current?.reveal(selectedPageId, {
        scroll: sidebarShown,
        flash: "ifMoved",
      });
    }
  }, [syncSidebar, selectedPageId, sidebarShown]);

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

  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const backToPalette = useCallback(() => setPaletteOpen(true), []);
  const actions = useAppActions({
    navigation,
    paletteOpen,
    openPalette,
    openPaletteIn,
    openPaletteForNewTab,
    inSettings: view === "settings",
    toggleSettings,
    closeSettings,
    toggleSidebar,
    revealInSidebar: reveal,
    focusMode,
    toggleFocusMode,
    openShortcuts,
  });
  useShortcutKeys(actions, {
    inSettings: view === "settings",
    sidebar: sidebarRef,
    pageEmpty: () => currentPage?.content.trim() === "",
  });

  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (
        !isTextField(target) &&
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
        <div
          ref={sidebarRef}
          data-sidebar
          style={{
            width: !sidebarShown
              ? 0
              : `var(--sidebar-width, ${SIDEBAR_WIDTH_PX.default}px)`,
          }}
          className={`relative transition-all duration-500 ease-out overflow-hidden ${!sidebarShown ? "opacity-0 -translate-x-4 pointer-events-none" : "opacity-100 translate-x-0"}`}
        >
          <Sidebar onOpenSettings={toggleSettings} onOpenSearch={openPalette} />
          {sidebarShown && <SidebarResizeHandle />}
        </div>
        {!focusMode && (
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
            onNewTab={actions.newTab.run}
          />
        ) : (
          <Home onOpenSearch={openPalette} />
        )}
      </div>
      <SettingsDialog open={view === "settings"} onClose={closeSettings} />

      <MovePageDialog />
      <DeletePagesDialog />
      <KeyboardShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      {paletteOpen && (
        <CommandPalette
          key={paletteKey}
          initialView={paletteView}
          newTab={paletteNewTab}
          navigation={navigation}
          actions={actions}
          onClose={handleClosePalette}
          onOpenPage={closeSettings}
          onFocusAway={() => editorHandle.current?.focus()}
        />
      )}
      <AiEdit onBack={backToPalette} />
      {conflicts.length > 0 && (
        <MergeEditor
          files={conflicts}
          onFinish={finishMerge}
          onCancel={abortMerge}
        />
      )}
      <VaultDialogs />
    </>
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
    if (!isAndroid) return checkForUpdatesInBackground();
    const timer = setTimeout(showApkUpdateToast, 3000);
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
        <TooltipProvider>
          <PagesProvider>
            <Toaster />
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
