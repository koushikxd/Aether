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
import { useSystemBack } from "./useSystemBack";

/**
 * The phone layout: home, then a page, then its sub-pages, one screen each.
 * Back, on screen or Android's, goes up one level.
 */
export function MobileApp() {
  const { workspace, isLoading, pages, selectedPageId } = usePagesData();
  const { selectPage, closePage } = usePagesActions();
  const { conflicts, finishMerge, abortMerge } = useGit();
  const [inSettings, setInSettings] = useState(false);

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
  useSystemBack(atHome ? null : goUp);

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
          <MobilePage onBack={goUp} />
        ) : (
          <MobileHome onOpenSettings={() => setInSettings(true)} />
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
          onFinish={finishMerge}
          onCancel={abortMerge}
        />
      )}
      <VaultDialogs />
    </div>
  );
}
