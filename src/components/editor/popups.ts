import type { Editor } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import type { SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import tippy, { type Instance, type Props } from "tippy.js";
import type { SuggestionListRef } from "./SuggestionList";

/** A popup at `rect`, above everything, that stays until destroyed. */
export function popupAt(
  rect: () => DOMRect,
  content: Element,
  options: Partial<Props> = {},
): Instance {
  return tippy(document.body, {
    getReferenceClientRect: rect,
    appendTo: () => document.body,
    content,
    showOnCreate: true,
    interactive: true,
    trigger: "manual",
    placement: "bottom-start",
    offset: [0, 8],
    ...options,
  });
}

/** The box around the text from `from` to `to`, or the cursor's line box when they meet. */
export function selectionRect(
  editor: Editor,
  from: number,
  to: number,
): DOMRect {
  if (from !== to) {
    try {
      const start = editor.view.domAtPos(from);
      const end = editor.view.domAtPos(to);
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      return range.getBoundingClientRect();
    } catch (error) {
      console.error("Range creation failed:", error);
    }
  }
  const { left, top, bottom } = editor.view.coordsAtPos(from);
  return new DOMRect(left, top, 2, bottom - top);
}

interface ListProps<Item> {
  items: Item[];
  command: (item: Item) => void;
}

/** Shows a suggestion plugin's items in `List`, in a popup under the typed text. */
export function suggestionPopup<Item>(
  List: ForwardRefExoticComponent<
    ListProps<Item> & RefAttributes<SuggestionListRef>
  >,
): SuggestionOptions<Item>["render"] {
  return () => {
    let component: ReactRenderer<SuggestionListRef, ListProps<Item>> | null =
      null;
    let popup: Instance | null = null;
    const rect = (props: SuggestionProps<Item>) => () =>
      props.clientRect?.() ?? new DOMRect();

    return {
      onStart: (props) => {
        component = new ReactRenderer(List, {
          props: { items: props.items, command: props.command },
          editor: props.editor,
        });
        popup = popupAt(rect(props), component.element, {
          offset: [0, 4],
          popperOptions: {
            modifiers: [
              { name: "flip", options: { fallbackPlacements: ["top-start"] } },
            ],
          },
        });
      },
      onUpdate: (props) => {
        // Each keystroke first reports no items while it fetches them. Placed
        // at that empty list's height, the list never flips above the text
        // near the window's bottom, so keep the last list until items come.
        if (props.loading) return;
        component?.updateProps({ items: props.items, command: props.command });
        popup?.setProps({ getReferenceClientRect: rect(props) });
      },
      onKeyDown: (props) => {
        if (props.event.key === "Escape") {
          popup?.hide();
          return true;
        }
        return component?.ref?.onKeyDown(props) ?? false;
      },
      onExit: () => {
        popup?.destroy();
        component?.destroy();
        popup = null;
        component = null;
      },
    };
  };
}
