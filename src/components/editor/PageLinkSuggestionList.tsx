import { forwardRef } from "react";
import type { PageMetadata } from "../../types/page";
import { placeIfAmbiguous } from "../../lib/pageIds";
import { AddPageIcon } from "../icons";
import type { NewPage } from "./PageLinkSuggestion";
import { SuggestionList, type SuggestionListRef } from "./SuggestionList";

export type PageLinkSuggestionListRef = SuggestionListRef;

interface PageLinkSuggestionListProps {
  items: (PageMetadata | NewPage)[];
  command: (item: PageMetadata | NewPage) => void;
}

export function NewPageLabel({ title }: { title: string }) {
  return (
    <span className="flex items-center gap-2 min-w-0 text-sm leading-snug font-medium">
      <AddPageIcon className="w-4.5 h-4.5 shrink-0 stroke-[1.5] text-text-muted" />
      <span className="truncate" title={title}>
        New sub-page "{title}"
      </span>
    </span>
  );
}

export const PageLinkSuggestionList = forwardRef<
  PageLinkSuggestionListRef,
  PageLinkSuggestionListProps
>(({ items, command }, ref) => (
  <SuggestionList
    ref={ref}
    items={items}
    command={command}
    itemKey={(item) => ("newTitle" in item ? "" : item.id)}
    width="w-72"
    emptyText="No matching pages."
    renderItem={(item) => {
      if ("newTitle" in item) return <NewPageLabel title={item.newTitle} />;
      const pages = items.filter((other) => "id" in other);
      const detail = placeIfAmbiguous(item, pages) ?? item.preview;
      return (
        <div className="flex flex-col min-w-0">
          <span
            className="text-sm leading-snug font-medium truncate"
            title={item.title}
          >
            {item.title}
          </span>
          {detail && (
            <span className="text-xs text-text-muted truncate mt-0.5">
              {detail}
            </span>
          )}
        </div>
      );
    }}
  />
));
PageLinkSuggestionList.displayName = "PageLinkSuggestionList";
