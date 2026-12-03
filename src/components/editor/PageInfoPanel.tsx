import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { IconButton, Tooltip } from "../ui";
import { CopyIcon, InfoIcon } from "../icons";
import { formatDateTime } from "../../lib/dates";
import * as pagesService from "../../services/pages";
import { usePagesData } from "../../context/PagesContext";
import { copyPagePath } from "../pages/copyPagePath";
import { menuSeparatorClass } from "../ui/menu";

interface PageInfoPanelProps {
  pageId: string;
  modified: number;
  /** Plain text of the page as edited right now, one line per block. */
  getText: () => string;
}

function countText(text: string) {
  return {
    words: text.split(/\s+/).filter(Boolean).length,
    // Block breaks are not characters
    characters: text.replace(/\n/g, "").length,
  };
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-6">
      <dt className="text-text-muted whitespace-nowrap">{label}</dt>
      <dd className="text-text text-right">{value}</dd>
    </div>
  );
}

export function PageInfoPanel({
  pageId,
  modified,
  getText,
}: PageInfoPanelProps) {
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState({ words: 0, characters: 0 });
  // `at` is null when the platform records no creation time
  const [created, setCreated] = useState<{
    id: string;
    at: number | null;
  } | null>(null);
  // Undefined until the backend answers, so the row holds its place meanwhile
  const createdAt = created?.id === pageId ? created.at : undefined;
  const { workspace } = usePagesData();
  const [path, setPath] = useState<string | null>(null);
  // Shown relative to the workspace; copied whole
  const shownPath =
    path && workspace && path.startsWith(workspace)
      ? path.slice(workspace.length + 1)
      : path;

  // The menu is modal, so the text cannot change while it is open.
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setCounts(countText(getText()));
    pagesService.getPageInfo(pageId).then(
      (info) => setCreated({ id: pageId, at: info.created }),
      () => setCreated({ id: pageId, at: null }),
    );
    pagesService.pagePath(pageId).then(setPath, () => setPath(null));
  };

  return (
    <DropdownMenu.Root open={open} onOpenChange={handleOpenChange}>
      <Tooltip content="Page info">
        <DropdownMenu.Trigger asChild>
          <IconButton aria-label="Page info">
            <InfoIcon className="w-4.25 h-4.25 stroke-[1.6]" />
          </IconButton>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="w-88 bg-bg border border-border rounded-md shadow-lg py-1 z-50 text-sm"
          sideOffset={5}
          align="end"
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <dl className="px-3 py-1.5 flex flex-col gap-1.5">
            <Field label="Last modified" value={formatDateTime(modified)} />
            {createdAt !== null && (
              <Field
                label="Created"
                value={createdAt === undefined ? "" : formatDateTime(createdAt)}
              />
            )}
            <Field label="Words" value={counts.words.toLocaleString()} />
            <Field
              label="Characters"
              value={counts.characters.toLocaleString()}
            />
          </dl>
          {shownPath && (
            <>
              <DropdownMenu.Separator className={menuSeparatorClass} />
              <DropdownMenu.Item
                className="px-3 py-1.5 text-text-muted cursor-pointer outline-none hover:bg-bg-muted focus:bg-bg-muted flex items-center gap-2"
                onSelect={() => void copyPagePath(pageId)}
              >
                <span className="truncate flex-1" title={path ?? undefined}>
                  {shownPath}
                </span>
                <CopyIcon className="w-4 h-4 stroke-[1.6] shrink-0" />
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
