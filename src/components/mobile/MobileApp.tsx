import { useCallback, useState, type ReactNode } from "react";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { useGit } from "../../context/GitContext";
import { isAndroid } from "../../lib/platform";
import { parentOf } from "../../lib/pageIds";
import { MergeEditor } from "../git/MergeEditor";
import { VaultDialogs } from "../vault/KeyDialogs";
import { Initializing } from "../layout/Initializing";
import { WorkspacePicker } from "../layout/WorkspacePicker";
import { CloneScreen } from "./CloneScreen";
import { MobileHome } from "./MobileHome";
import { MobilePage } from "./MobilePage";
import { MobileSettings } from "./MobileSettings";
import { SyncStatus } from "./SyncStatus";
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
  const syncStatus = (
    <SyncStatus sync={sync} onOpenConflicts={() => setMergeOpen(true)} />
  );

  const goUp = useCallback(() => {
    if (inSettings) {
      setInSettings(false);
      return;
    }
    if (!selectedPageId) return;
    const parent = parentOf(selectedPageId);
    if (parent && pages.some((page) => page.id === parent)) {
      void selectPage(parent);
    } else {
      closePage();
    }
  }, [inSettings, selectedPageId, pages, selectPage, closePage]);

  // At home, Back is Android's own and leaves the app
  const atHome = !workspace || (!inSettings && !selectedPageId);
  useSystemBack(mergeOpen ? () => setMergeOpen(false) : atHome ? null : goUp);

  let screen: ReactNode;
  if (isLoading) {
    screen = <Initializing />;
  } else if (!workspace) {
    screen = isAndroid ? <CloneScreen /> : <WorkspacePicker />;
  } else {
    screen = (
      <div data-mobile-shell className="h-full flex flex-col">
        {inSettings ? (
          <MobileSettings onBack={goUp} />
        ) : selectedPageId ? (
          <MobilePage onBack={goUp} syncStatus={syncStatus} />
        ) : (
          <MobileHome
            onOpenSettings={() => setInSettings(true)}
            syncStatus={syncStatus}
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
      <VaultDialogs />
    </div>
  );
}
