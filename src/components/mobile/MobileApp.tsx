import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { useGit } from "../../context/GitContext";
import { isAndroid } from "../../lib/platform";
import { parentOf } from "../../lib/pageIds";
import { MergeEditor } from "../git/MergeEditor";
import { DeletePagesDialog } from "../pages/DeletePagesDialog";
import { MovePageDialog } from "../pages/MovePageDialog";
import { closeTopSheet, useSheetOpen } from "../ui";
import { VaultDialogs } from "../vault/KeyDialogs";
import { Initializing } from "../layout/Initializing";
import { WorkspacePicker } from "../layout/WorkspacePicker";
import { CloneScreen } from "./CloneScreen";
import { MobileHome } from "./MobileHome";
import { MobilePage } from "./MobilePage";
import { MobileSettings } from "./MobileSettings";
import { slideTo, useScreenSlide } from "./screenSlide";
import { SyncNowButton, SyncStatus } from "./SyncStatus";
import { useMobileSync } from "./useMobileSync";
import { useSystemBack } from "./useSystemBack";

/**
 * The phone layout: home, then a page, then its sub-pages, one screen each.
 * Back, on screen or Android's, goes up one level.
 */
export function MobileApp() {
  const { workspace, isLoading, pages, selectedPageId } = usePagesData();
  const { selectPage, closePage } = usePagesActions();
  const { conflicts, abortMerge } = useGit();
  const [inSettings, setInSettings] = useState(false);
  const sync = useMobileSync();
  // Syncs run on their own, so conflicts wait in the header until tapped
  const [mergeOpen, setMergeOpen] = useState(false);
  // A finished or canceled merge closes it, so the next one waits again
  if (mergeOpen && conflicts.length === 0) setMergeOpen(false);
  const openConflicts = () => setMergeOpen(true);

  const goUp = useCallback(() => {
    if (inSettings) {
      slideTo("home", true);
      setInSettings(false);
      return;
    }
    if (!selectedPageId) return;
    const parent = parentOf(selectedPageId);
    if (parent && pages.some((page) => page.id === parent)) {
      slideTo(parent, true);
      void selectPage(parent);
    } else {
      slideTo("home", true);
      closePage();
    }
  }, [inSettings, selectedPageId, pages, selectPage, closePage]);

  const shellRef = useRef<HTMLDivElement>(null);
  useScreenSlide(
    shellRef,
    inSettings ? "settings" : (selectedPageId ?? "home"),
  );

  // The pressed state in App.css, which desktop does not show
  useEffect(() => {
    document.documentElement.dataset.shell = "mobile";
    return () => {
      delete document.documentElement.dataset.shell;
    };
  }, []);

  // At home, Back is Android's own and leaves the app. An open sheet closes
  // first, as Android's do.
  const sheetOpen = useSheetOpen();
  const atHome = !workspace || (!inSettings && !selectedPageId);
  useSystemBack(
    sheetOpen
      ? closeTopSheet
      : mergeOpen
        ? () => setMergeOpen(false)
        : atHome
          ? null
          : goUp,
  );

  let screen: ReactNode;
  if (isLoading) {
    screen = <Initializing />;
  } else if (!workspace) {
    screen = isAndroid ? <CloneScreen /> : <WorkspacePicker />;
  } else {
    screen = (
      <div ref={shellRef} data-mobile-shell className="h-full flex flex-col">
        {inSettings ? (
          <MobileSettings onBack={goUp} />
        ) : selectedPageId ? (
          <MobilePage
            onBack={goUp}
            syncAlert={
              <SyncStatus
                sync={sync}
                onOpenConflicts={openConflicts}
                alertsOnly
              />
            }
          />
        ) : (
          <MobileHome
            onOpenSettings={() => {
              slideTo("settings");
              setInSettings(true);
            }}
            syncStatus={
              <SyncStatus sync={sync} onOpenConflicts={openConflicts} />
            }
            syncButton={<SyncNowButton sync={sync} />}
          />
        )}
      </div>
    );
  }

  return (
    // The Android app draws under the status bar
    <div className="h-full pt-[env(safe-area-inset-top)] bg-bg text-text">
      {screen}
      {conflicts.length > 0 && (
        <MergeEditor
          files={conflicts}
          onFinish={sync.finishMerge}
          onCancel={abortMerge}
          mobile={{ open: mergeOpen, onClose: () => setMergeOpen(false) }}
        />
      )}
      <MovePageDialog />
      <DeletePagesDialog />
      <VaultDialogs />
    </div>
  );
}
