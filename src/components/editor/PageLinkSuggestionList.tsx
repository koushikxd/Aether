import { forwardRef } from "react";
import type { PageMetadata } from "../../types/page";
import { placeIfAmbiguous } from "../../lib/pageIds";
import { SuggestionList, type SuggestionListRef } from "./SuggestionList";

export type PageLinkSuggestionListRef = SuggestionListRef;

interface PageLinkSuggestionListProps {
  items: PageMetadata[];
  command: (item: PageMetadata) => void;
}

export const PageLinkSuggestionList = forwardRef<
  PageLinkSuggestionListRef,
  PageLinkSuggestionListProps
>(({ items, command }, ref) => (
  <SuggestionList
    ref={ref}
    items={items}
    command={command}
    itemKey={(item) => item.id}
    width="w-72"
    emptyText="No matching pages."
    renderItem={(item) => {
      const detail = placeIfAmbiguous(item, items) ?? item.preview;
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
