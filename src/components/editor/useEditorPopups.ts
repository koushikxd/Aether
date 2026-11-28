import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { ReactRenderer } from "@tiptap/react";
import type { Instance } from "tippy.js";
import { toast } from "sonner";
import { BlockMathEditor } from "./BlockMathEditor";
import { LinkEditor } from "./LinkEditor";
import { normalizeBlockMath } from "./MathExtensions";
import { normalizeUrl } from "./links";
import { popupAt, selectionRect } from "./popups";

/** The box of the node at `pos`, or of the positions around it before it renders. */
function nodeRect(editor: Editor, pos: number, nodeSize: number): DOMRect {
  const dom = editor.view.nodeDOM(pos);
  if (dom instanceof HTMLElement) return dom.getBoundingClientRect();
  const start = editor.view.coordsAtPos(pos);
  const end = editor.view.coordsAtPos(pos + nodeSize);
  const left = Math.min(start.left, end.left);
  const top = Math.min(start.top, end.top);
  const right = Math.max(start.right, end.right);
  const bottom = Math.max(start.bottom, end.bottom);
  return new DOMRect(
    left,
    top,
    Math.max(2, right - left),
    Math.max(20, bottom - top),
  );
}

/**
 * The link and math editors that open in a popup at the cursor. One shows at
 * a time. Cmd/Ctrl+Shift+L in the editor opens the link editor.
 */
export function useEditorPopups(editorRef: RefObject<Editor | null>) {
  const popupRef = useRef<Instance | null>(null);

  const close = useCallback(() => {
    popupRef.current?.destroy();
    popupRef.current = null;
  }, []);

  const show = useCallback(
    (
      rect: () => DOMRect,
      component: { element: Element; destroy: () => void },
    ) => {
      popupRef.current = popupAt(rect, component.element, {
        onDestroy: () => component.destroy(),
      });
    },
    [],
  );

  const openLink = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    close();
    const existingUrl: unknown = editor.getAttributes("link").href;
    const initialUrl = typeof existingUrl === "string" ? existingUrl : "";
    const { from, to } = editor.state.selection;
    const component = new ReactRenderer(LinkEditor, {
      props: {
        initialUrl,
        // Asks for the link text only when there is none to link
        initialText: from !== to || initialUrl ? undefined : "",
        onSubmit: (url: string, text?: string) => {
          const href = normalizeUrl(url);
          if (!href) {
            editor.chain().focus().extendMarkRange("link").unsetLink().run();
          } else if (text === undefined) {
            editor
              .chain()
              .focus()
              .extendMarkRange("link")
              .setLink({ href })
              .run();
          } else if (text.trim()) {
            editor
              .chain()
              .focus()
              .insertContent({
                type: "text",
                text: text.trim(),
                marks: [{ type: "link", attrs: { href } }],
              })
              .run();
          }
          close();
        },
        onRemove: () => {
          editor.chain().focus().extendMarkRange("link").unsetLink().run();
          close();
        },
        onCancel: () => {
          editor.commands.focus();
          close();
        },
      },
      editor,
    });
    show(() => selectionRect(editor, from, to), component);
  }, [editorRef, close, show]);

  const editMath = useCallback(
    (pos: number) => {
      const editor = editorRef.current;
      if (!editor) return;
      close();
      const node = editor.state.doc.nodeAt(pos);
      if (node?.type.name !== "blockMath" && node?.type.name !== "inlineMath") {
        return;
      }
      const after = pos + node.nodeSize;
      const component = new ReactRenderer(BlockMathEditor, {
        props: {
          initialLatex: String(node.attrs.latex ?? ""),
          onSubmit: (latex: string) => {
            const trimmed = latex.trim();
            if (!trimmed) {
              toast.error("Please enter a formula.");
              return;
            }
            editor
              .chain()
              .focus()
              .command(({ tr }) => {
                tr.setNodeMarkup(pos, undefined, {
                  ...node.attrs,
                  latex: trimmed,
                });
                return true;
              })
              .setTextSelection(after)
              .run();
            close();
          },
          onCancel: () => {
            // After the node, not back to a NodeSelection, whose native
            // selection highlight would bleed around it
            editor.chain().focus().setTextSelection(after).run();
            close();
          },
        },
        editor,
      });
      show(() => nodeRect(editor, pos, node.nodeSize), component);
    },
    [editorRef, close, show],
  );

  const addBlockMath = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    close();
    const { selection, doc } = editor.state;
    const { from, to, empty, $from } = selection;

    // At or next to a math block: edit that one
    if (
      selection instanceof NodeSelection &&
      selection.node.type.name === "blockMath"
    ) {
      editMath(from);
      return;
    }
    if (!empty) {
      const selected = doc.nodeAt(from);
      if (
        selected?.type.name === "blockMath" &&
        from + selected.nodeSize === to
      ) {
        editMath(from);
        return;
      }
    } else if ($from.nodeBefore?.type.name === "blockMath") {
      editMath(from - $from.nodeBefore.nodeSize);
      return;
    } else if ($from.nodeAfter?.type.name === "blockMath") {
      editMath(from);
      return;
    }

    const initialLatex = normalizeBlockMath(
      empty ? "" : doc.textBetween(from, to, "\n"),
    );
    const component = new ReactRenderer(BlockMathEditor, {
      props: {
        initialLatex,
        onSubmit: (latex: string) => {
          const trimmed = latex.trim();
          if (!trimmed) {
            toast.error("Please enter a formula.");
            return;
          }
          const inserted = editor
            .chain()
            .focus()
            .insertContentAt(
              { from, to },
              { type: "blockMath", attrs: { latex: trimmed } },
            )
            .command(({ state, tr, dispatch }) => {
              if (!dispatch) return true;
              // Into the block after the math, or a new paragraph there
              const { $to } = tr.selection;
              if ($to.nodeAfter?.isTextblock) {
                tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1));
                tr.scrollIntoView();
                return true;
              }
              const paragraphType =
                state.schema.nodes.paragraph ??
                $to.parent.type.contentMatch.defaultType;
              const paragraph = paragraphType?.create();
              const insertPos = $to.nodeAfter ? $to.pos : $to.end();
              if (paragraph) {
                const $insert = tr.doc.resolve(insertPos);
                if (
                  $insert.parent.canReplaceWith(
                    $insert.index(),
                    $insert.index(),
                    paragraph.type,
                  )
                ) {
                  tr.insert(insertPos, paragraph);
                  tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
                }
              }
              tr.scrollIntoView();
              return true;
            })
            .run();
          if (inserted) close();
        },
        onCancel: () => {
          editor.commands.focus();
          close();
        },
      },
      editor,
    });
    show(() => selectionRect(editor, from, to), component);
  }, [editorRef, close, show, editMath]);

  const addInlineMath = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    close();
    const pos = editor.state.selection.from;
    const component = new ReactRenderer(BlockMathEditor, {
      props: {
        initialLatex: "",
        onSubmit: (latex: string) => {
          const trimmed = latex.trim();
          if (!trimmed) {
            toast.error("Please enter a formula.");
            return;
          }
          editor
            .chain()
            .focus()
            .insertContentAt(pos, {
              type: "inlineMath",
              attrs: { latex: trimmed },
            })
            .run();
          close();
        },
        onCancel: () => {
          editor.commands.focus();
          close();
        },
      },
      editor,
    });
    show(() => selectionRect(editor, pos, pos), component);
  }, [editorRef, close, show]);

  useEffect(() => close, [close]);

  return { openLink, editMath, addBlockMath, addInlineMath };
}
