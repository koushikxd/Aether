import type { Editor } from "@tiptap/react";
import { toast } from "sonner";
import type { PageLocation } from "../../lib/assetPaths";
import { errorMessage } from "../../lib/errors";
import { leafOf } from "../../lib/pageIds";
import { plainTextFromMarkdown } from "../../lib/plainText";
import { fileName, plural } from "../../lib/utils";
import * as exportService from "../../services/export";
import { pickSavePath, saveTextFile } from "../../services/files";
import { copyToClipboard } from "../../services/system";
import { CopyIcon, DownloadIcon } from "../icons";
import { editorMarkdown } from "./markdown";
import { pageClipboardHtml } from "./pageHtml";

export type CopyFormat = "markdown" | "plain" | "html";

export const PAGE_EXPORT_IDS = [
  "copyMarkdown",
  "copyPlain",
  "copyHtml",
  "print",
  "exportMarkdown",
  "exportZip",
  "exportHtml",
] as const;

export type PageExportId = (typeof PAGE_EXPORT_IDS)[number];

interface PageExport {
  label: string;
  Icon: typeof CopyIcon;
  separated?: boolean;
  workspaceOnly?: boolean;
}

export const PAGE_EXPORTS: Record<PageExportId, PageExport> = {
  copyMarkdown: { label: "Copy Markdown", Icon: CopyIcon },
  copyPlain: { label: "Copy plain text", Icon: CopyIcon },
  copyHtml: { label: "Copy HTML", Icon: CopyIcon },
  print: { label: "Print as PDF", Icon: DownloadIcon, separated: true },
  exportMarkdown: { label: "Export Markdown", Icon: DownloadIcon },
  exportZip: { label: "Export zip", Icon: DownloadIcon, workspaceOnly: true },
  exportHtml: { label: "Export HTML", Icon: DownloadIcon, workspaceOnly: true },
};

const COPIED: Record<CopyFormat, string> = {
  markdown: "Copied as Markdown",
  plain: "Copied as plain text",
  html: "Copied as HTML",
};

async function pageText(
  editor: Editor,
  location: PageLocation | null,
  format: CopyFormat,
): Promise<string> {
  if (format === "html") {
    return location ? pageClipboardHtml(editor, location) : editor.getHTML();
  }
  const markdown = editorMarkdown(editor, location);
  return format === "plain" ? plainTextFromMarkdown(markdown) : markdown;
}

export async function copyPage(
  editor: Editor,
  location: PageLocation | null,
  format: CopyFormat,
): Promise<boolean> {
  try {
    const text = await pageText(editor, location, format);
    await copyToClipboard(text);
    toast.success(COPIED[format]);
    return true;
  } catch (error) {
    toast.error(errorMessage(error, "Could not copy the page. Try again."));
    return false;
  }
}

export async function exportMarkdown(
  editor: Editor,
  location: PageLocation | null,
  name: string,
): Promise<boolean> {
  try {
    const saved = await saveTextFile(editorMarkdown(editor, location), name, {
      name: "Markdown",
      extensions: ["md"],
    });
    if (saved) toast.success("Markdown exported");
    return saved;
  } catch (error) {
    toast.error(
      errorMessage(error, "Could not export the Markdown. Try again."),
    );
    return false;
  }
}

async function exportZip(name: string, write: (dest: string) => Promise<void>) {
  const dest = await pickSavePath(name, exportService.ZIP_FILTER);
  if (!dest) return;
  toast.promise(write(dest), {
    loading: "Exporting zip...",
    success: "Zip exported",
    error: (error: unknown) =>
      errorMessage(error, "Could not export the zip. Try again."),
  });
}

export function exportPageZip(
  id: string,
  markdown: string,
  includePrivate: boolean,
) {
  return exportZip(leafOf(id), (dest) =>
    exportService.exportPageZip(id, markdown, includePrivate, dest),
  );
}

export function exportWorkspaceZip(workspace: string, includePrivate: boolean) {
  return exportZip(fileName(workspace), (dest) =>
    exportService.exportWorkspaceZip(includePrivate, dest),
  );
}

export async function importZipFile(): Promise<boolean> {
  const path = await exportService.pickZip();
  if (!path) return false;
  const imported = exportService.importZip(path);
  toast.promise(imported, {
    loading: "Importing zip...",
    success: (count) =>
      count === 0
        ? "Nothing new to import. Every file in the zip is already in this workspace."
        : `Imported ${plural(count, "file")}`,
    error: (error: unknown) =>
      errorMessage(
        error,
        "Could not import the zip. Check that it is a zip exported from Aether, then try again.",
      ),
  });
  return imported.then(
    (count) => count > 0,
    () => false,
  );
}
