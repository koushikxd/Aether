import { useCallback, useMemo } from "react";
import { useOptionalPages } from "../../context/PagesContext";
import { getWorkspace } from "../../services/pages";
import type { Page } from "../../types/page";
import { useLatest } from "./useLatest";

/** A markdown file opened on its own, outside the workspace, in a preview window. */
export interface PreviewModeData {
  content: string | null;
  title: string;
  filePath: string;
  modified: number;
  hasExternalChanges: boolean;
  reloadVersion: number;
  save: (content: string) => Promise<void>;
  reload: () => Promise<void>;
}

type PagesValue = NonNullable<ReturnType<typeof useOptionalPages>>;

/** Where the editor's page comes from and goes to: a workspace page or a preview file. */
export interface PageSource {
  page: Page | null;
  save: PagesValue["savePage"];
  hasExternalChanges: boolean;
  reload: () => Promise<void>;
  /** Changes when the user asks to reload the page from disk. */
  reloadVersion: number;
  /** The workspace the page is in, for its relative paths; null for a preview file. */
  workspace: string | null;
  /** Where inserted files are copied: the open workspace, also for a preview file. */
  assetWorkspace: () => Promise<string | null>;
}

export function usePageSource(
  preview: PreviewModeData | undefined,
): PageSource {
  // Called in preview mode too, where it is null, to keep the hook order
  const pagesCtx = useOptionalPages();
  const workspaceRef = useLatest(pagesCtx?.workspace ?? null);

  // `preview` is a new object every render, so memoize on its fields
  const content = preview?.content;
  const filePath = preview?.filePath ?? "";
  const title = preview?.title ?? "";
  const modified = preview?.modified ?? 0;
  const previewPage = useMemo(
    () =>
      content != null
        ? { id: filePath, title, content, path: filePath, modified }
        : null,
    [content, filePath, title, modified],
  );
  const previewSave = preview?.save;
  const savePreview = useCallback(
    async (markdown: string) => {
      await previewSave?.(markdown);
    },
    [previewSave],
  );
  const workspaceAssets = useCallback(
    () => Promise.resolve(workspaceRef.current),
    [workspaceRef],
  );

  if (preview) {
    return {
      page: previewPage,
      save: savePreview,
      hasExternalChanges: preview.hasExternalChanges,
      reload: preview.reload,
      reloadVersion: preview.reloadVersion,
      workspace: null,
      assetWorkspace: getWorkspace,
    };
  }
  if (!pagesCtx) {
    throw new Error("The editor needs a PagesProvider outside preview mode");
  }
  return {
    page: pagesCtx.currentPage,
    save: pagesCtx.savePage,
    hasExternalChanges: pagesCtx.hasExternalChanges,
    reload: pagesCtx.reloadCurrentPage,
    reloadVersion: pagesCtx.reloadVersion,
    workspace: pagesCtx.workspace,
    assetWorkspace: workspaceAssets,
  };
}
