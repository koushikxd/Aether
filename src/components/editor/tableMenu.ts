import type { Editor } from "@tiptap/core";
import { Menu, MenuItem, PredefinedMenuItem } from "@tauri-apps/api/menu";

const item = (text: string, action: () => void) =>
  MenuItem.new({ text, action });
const separator = () => PredefinedMenuItem.new({ item: "Separator" });

/**
 * Right-click in the editor: puts the cursor where the click was and, in a
 * table, shows the native menu of row and column actions.
 */
export async function showTableMenu(
  editor: Editor,
  e: Pick<MouseEvent, "clientX" | "clientY" | "preventDefault">,
) {
  const clickPos = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
  if (!clickPos) return;
  editor.chain().focus().setTextSelection(clickPos.pos).run();
  if (!editor.isActive("table")) return;
  e.preventDefault();

  try {
    const { $anchor } = editor.state.selection;
    let cellDepth = $anchor.depth;
    while (
      cellDepth > 0 &&
      !["tableCell", "tableHeader"].includes($anchor.node(cellDepth).type.name)
    ) {
      cellDepth--;
    }
    if (cellDepth <= 0) return;
    // The cell's index in its row, and the row's in its table
    const isFirstColumn = $anchor.index(cellDepth - 1) === 0;
    const isFirstRow = $anchor.index(cellDepth - 2) === 0;

    const chain = () => editor.chain().focus();
    const items = await Promise.all([
      ...(isFirstColumn
        ? []
        : [item("Add column before", () => chain().addColumnBefore().run())]),
      item("Add column after", () => chain().addColumnAfter().run()),
      item("Delete column", () => chain().deleteColumn().run()),
      separator(),
      ...(isFirstRow
        ? []
        : [item("Add row above", () => chain().addRowBefore().run())]),
      item("Add row below", () => chain().addRowAfter().run()),
      item("Delete row", () => chain().deleteRow().run()),
      separator(),
      item("Toggle header row", () => chain().toggleHeaderRow().run()),
      item("Toggle header column", () => chain().toggleHeaderColumn().run()),
      separator(),
      item("Delete table", () => chain().deleteTable().run()),
    ]);
    await (await Menu.new({ items })).popup();
  } catch (err) {
    console.error("Table context menu error:", err);
  }
}
