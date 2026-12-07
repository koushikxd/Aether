import { useCallback, useMemo } from "react";
import { useOptionalPages } from "../../context/PagesContext";
import { getWorkspace } from "../../services/pages";
import type { Page } from "../../types/page";
import { useLatest } from "./useLatest";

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

export interface PageSource {
  page: Page | null;
  save: PagesValue["savePage"];
  hasExternalChanges: boolean;
  reload: () => Promise<void>;
  reloadVersion: number;
  workspace: string | null;
  assetWorkspace: () => Promise<string | null>;
}

export function usePageSource(
  preview: PreviewModeData | undefined,
): PageSource {
  const pagesCtx = useOptionalPages();
  const workspaceRef = useLatest(pagesCtx?.workspace ?? null);

  const content = preview?.content;
  const filePath = preview?.filePath ?? "";
  const title = preview?.title ?? "";
  const modified = preview?.modified ?? 0;
  const previewPage = useMemo(
    () =>
      content != null
        ? {
            id: filePath,
            title,
            preview: "",
            content,
            path: filePath,
            modified,
          }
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
