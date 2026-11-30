import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { useEditorState, type Editor as TiptapEditor } from "@tiptap/react";
import type { EditorState } from "@tiptap/pm/state";
import { usePagesData } from "../../context/PagesContext";
import type { PageMetadata } from "../../types/page";
import { cn } from "../../lib/utils";
import { Input } from "../ui";
import {
  AtSignIcon,
  ImageIcon,
  IndentIcon,
  KeyboardHideIcon,
  LinkIcon,
  OutdentIcon,
  PlusIcon,
  RedoIcon,
  RefreshCwIcon,
  TrashIcon,
  UndoIcon,
} from "../icons";
import {
  SLASH_COMMANDS,
  type SlashCommandItem,
  type SlashCommandOptions,
} from "./SlashCommand";
import { MARKS } from "./SelectionToolbar";
import {
  blockAt,
  currentBlockType,
  deleteBlock,
  insertBlockBelow,
  turnInto,
  TURN_INTO_TYPES,
} from "./blocks";

type Panel = "insert" | "style" | "turnInto" | "linkPage";

// The keyboard shrinks the visual viewport and leaves the layout viewport
// alone (seen on Android WebView 158), so the gap under the visual viewport
// is the keyboard.
function subscribeViewport(onChange: () => void) {
  const viewport = window.visualViewport;
  viewport?.addEventListener("resize", onChange);
  viewport?.addEventListener("scroll", onChange);
  return () => {
    viewport?.removeEventListener("resize", onChange);
    viewport?.removeEventListener("scroll", onChange);
  };
}

function keyboardHeight(): number {
  const viewport = window.visualViewport;
  if (!viewport) return 0;
  return Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
}

/** The list item type the caret is in, innermost first, for indenting. */
function listItemType(state: EditorState): "listItem" | "taskItem" {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === "listItem" || name === "taskItem") return name;
  }
  return "listItem";
}

// A tap on the toolbar must not take focus from the editor, or the keyboard
// closes. The page search box is the exception.
function keepEditorFocus(event: SyntheticEvent) {
  if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
}

const BUTTON_CLASS =
  "h-11 min-w-11 shrink-0 flex items-center justify-center rounded-md text-text-muted active:bg-bg-muted aria-pressed:bg-bg-muted aria-pressed:text-text aria-disabled:opacity-40 cursor-pointer";
const ROW_CLASS =
  "w-full h-11 shrink-0 flex items-center gap-3 px-4 text-left text-sm text-text active:bg-bg-muted cursor-pointer";

function ToolButton({
  label,
  icon: Icon,
  onClick,
  pressed,
  disabled,
  children,
}: {
  label: string;
  icon?: ComponentType<{ className?: string }>;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      // Not `disabled`: a tap on a disabled button would blur the editor
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
      className={BUTTON_CLASS}
    >
      {Icon ? <Icon className="w-5 h-5 stroke-[1.6]" /> : children}
    </button>
  );
}

function LinkPagePanel({
  onPick,
  onClose,
}: {
  onPick: (page: PageMetadata) => void;
  onClose: () => void;
}) {
  const { pages } = usePagesData();
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // The keyboard stays up, now for the search
  useEffect(() => input.current?.focus(), []);
  // As `[[` suggests them
  const q = query.toLowerCase();
  const matches = pages
    .filter((page) => page.title.toLowerCase().includes(q))
    .slice(0, 10);
  return (
    <div className="flex flex-col">
      <div className="p-2">
        <Input
          ref={input}
          type="search"
          aria-label="Link to page"
          placeholder="Search pages"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
          }}
        />
      </div>
      {matches.length === 0 ? (
        <p className="px-4 pb-3 text-sm text-text-muted">No matching pages</p>
      ) : (
        <div
          role="menu"
          aria-label="Pages to link"
          className="max-h-56 overflow-y-auto"
        >
          {matches.map((page) => (
            <button
              key={page.id}
              type="button"
              role="menuitem"
              onClick={() => onPick(page)}
              className={ROW_CLASS}
            >
              <span className="truncate">{page.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface MobileToolbarProps {
  editor: TiptapEditor;
  /** What the slash menu's inserts need from the editor around them. */
  slash: SlashCommandOptions;
  /** Opens the link editor on the selection. */
  onLink: () => void;
  /** Adds an image file the way a pasted one is added. */
  onImage: (file: File) => void;
  onLinkPage: (page: PageMetadata) => void;
}

/**
 * The phone's editing toolbar, pinned above the soft keyboard while the
 * editor has focus. Its sheets open above it.
 */
export function MobileToolbar({
  editor,
  slash,
  onLink,
  onImage,
  onLinkPage,
}: MobileToolbarProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const bottom = useSyncExternalStore(subscribeViewport, keyboardHeight);
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const item = listItemType(current.state);
      return {
        focused: current.isFocused,
        marks: MARKS.map(({ name }) => current.isActive(name)),
        link: current.isActive("link"),
        type: currentBlockType(current.state)?.label,
        canUndo: current.can().undo(),
        canRedo: current.can().redo(),
        canIndent: current.can().sinkListItem(item),
        canOutdent: current.can().liftListItem(item),
      };
    },
  });

  // Back in the editor, the keyboard is back: sheets close
  useEffect(() => {
    const close = () => setPanel(null);
    editor.on("focus", close);
    return () => {
      editor.off("focus", close);
    };
  }, [editor]);

  const toggle = (next: Panel) => {
    if (panel === next) {
      setPanel(null);
      editor.commands.focus();
    } else {
      setPanel(next);
    }
  };

  // An empty block becomes the new one, as with `/`; otherwise it goes below
  const insert = ({ run }: SlashCommandItem) => {
    setPanel(null);
    const { $from } = editor.state.selection;
    const block = blockAt($from);
    if ($from.parent.content.size > 0 && block) {
      insertBlockBelow(editor, block);
    } else {
      editor.commands.focus();
    }
    run(editor, slash);
  };

  const item = listItemType(editor.state);

  return (
    <>
      {/* Mounted while hidden too: the photo picker can blur the editor */}
      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onImage(file);
        }}
      />
      {(state.focused || panel) && (
        <div
          role="presentation"
          className="fixed inset-x-0 z-40 bg-bg border-t border-border"
          style={{
            bottom,
            // Clears Android's gesture bar while no keyboard covers it
            paddingBottom:
              bottom === 0 ? "env(safe-area-inset-bottom)" : undefined,
          }}
          onPointerDown={keepEditorFocus}
          onMouseDown={keepEditorFocus}
        >
          {panel === "insert" && (
            <div
              role="menu"
              aria-label="Insert block"
              className="max-h-72 overflow-y-auto py-1 border-b border-border"
            >
              {SLASH_COMMANDS.map((command) => (
                <button
                  key={command.label}
                  type="button"
                  role="menuitem"
                  onClick={() => insert(command)}
                  className={ROW_CLASS}
                >
                  <span className="text-text-muted [&_svg]:stroke-[1.5]">
                    <command.icon />
                  </span>
                  {command.label}
                </button>
              ))}
            </div>
          )}
          {panel === "style" && (
            <div
              role="toolbar"
              aria-label="Text style"
              className="flex overflow-x-auto px-1 border-b border-border"
            >
              {MARKS.map(({ name, label, icon }, i) => (
                <ToolButton
                  key={name}
                  label={label}
                  icon={icon}
                  pressed={state.marks[i]}
                  onClick={() => editor.chain().focus().toggleMark(name).run()}
                />
              ))}
              <ToolButton
                label="Link"
                icon={LinkIcon}
                pressed={state.link}
                onClick={onLink}
              />
            </div>
          )}
          {panel === "turnInto" && (
            <div
              role="menu"
              aria-label="Turn into"
              className="max-h-72 overflow-y-auto py-1 border-b border-border"
            >
              {TURN_INTO_TYPES.map((type) => (
                <button
                  key={type.label}
                  type="button"
                  role="menuitemradio"
                  aria-checked={state.type === type.label}
                  onClick={() => {
                    setPanel(null);
                    turnInto(editor, type);
                  }}
                  className={cn(
                    ROW_CLASS,
                    state.type === type.label && "bg-bg-muted",
                  )}
                >
                  <type.icon className="w-4.5 h-4.5 stroke-[1.6] text-text-muted" />
                  {type.label}
                </button>
              ))}
            </div>
          )}
          {panel === "linkPage" && (
            <div className="border-b border-border">
              <LinkPagePanel
                onPick={(page) => {
                  setPanel(null);
                  onLinkPage(page);
                }}
                onClose={() => toggle("linkPage")}
              />
            </div>
          )}
          <div
            role="toolbar"
            aria-label="Editor toolbar"
            className="flex items-center"
          >
            <div className="flex-1 flex items-center overflow-x-auto px-1">
              <ToolButton
                label="Insert block"
                icon={PlusIcon}
                pressed={panel === "insert"}
                onClick={() => {
                  if (panel === "insert") {
                    toggle("insert");
                    return;
                  }
                  setPanel("insert");
                  // The sheet takes the keyboard's place
                  editor.commands.blur();
                }}
              />
              <ToolButton
                label="Text style"
                pressed={panel === "style"}
                onClick={() => toggle("style")}
              >
                <span className="text-[15px] font-medium">Aa</span>
              </ToolButton>
              <ToolButton
                label="Turn into"
                icon={RefreshCwIcon}
                pressed={panel === "turnInto"}
                onClick={() => toggle("turnInto")}
              />
              <ToolButton
                label="Add image"
                icon={ImageIcon}
                onClick={() => imageInput.current?.click()}
              />
              <ToolButton
                label="Undo"
                icon={UndoIcon}
                disabled={!state.canUndo}
                onClick={() => editor.chain().focus().undo().run()}
              />
              <ToolButton
                label="Redo"
                icon={RedoIcon}
                disabled={!state.canRedo}
                onClick={() => editor.chain().focus().redo().run()}
              />
              <ToolButton
                label="Link to page"
                icon={AtSignIcon}
                pressed={panel === "linkPage"}
                onClick={() => toggle("linkPage")}
              />
              <ToolButton
                label="Indent"
                icon={IndentIcon}
                disabled={!state.canIndent}
                onClick={() => editor.chain().focus().sinkListItem(item).run()}
              />
              <ToolButton
                label="Outdent"
                icon={OutdentIcon}
                disabled={!state.canOutdent}
                onClick={() => editor.chain().focus().liftListItem(item).run()}
              />
              <ToolButton
                label="Delete block"
                icon={TrashIcon}
                onClick={() => {
                  const block = blockAt(editor.state.selection.$from);
                  if (block) deleteBlock(editor, block);
                }}
              />
            </div>
            <div className="shrink-0 px-1 border-l border-border">
              <ToolButton
                label="Close keyboard"
                icon={KeyboardHideIcon}
                onClick={() => {
                  setPanel(null);
                  editor.commands.blur();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
