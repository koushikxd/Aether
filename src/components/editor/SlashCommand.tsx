import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion } from "@tiptap/suggestion";
import type { Editor as TiptapEditor } from "@tiptap/core";
import type { ComponentType } from "react";
import {
  BlockMathIcon,
  SeparatorIcon,
  ImageIcon,
  TableIcon,
  BracketsIcon,
  WorkflowIcon,
  PageIcon,
  PaperclipIcon,
} from "../icons";
import { isAndroid } from "../../lib/platform";
import { BLOCK_TYPES } from "./blocks";
import { suggestionPopup } from "./popups";
import { SlashCommandList } from "./SlashCommandList";

/** Inserts that need the editor around this extension: a file picker, a popup, a new page. */
export interface SlashCommandOptions {
  onBlockMath: () => void;
  onInlineMath: () => void;
  onFile: () => void;
  onImage: () => void;
  onSubPage: () => void;
}

export interface SlashCommandItem {
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  aliases: string[];
  run: (editor: TiptapEditor, options: SlashCommandOptions) => void;
}

const ALL_COMMANDS: SlashCommandItem[] = [
  ...BLOCK_TYPES.map(
    ({ label, description, icon, aliases, apply }): SlashCommandItem => ({
      label,
      description,
      icon,
      aliases,
      run: (editor) => {
        apply(editor.chain().focus()).run();
      },
    }),
  ),
  {
    label: "Mermaid diagram",
    description: "Mermaid diagram block",
    icon: WorkflowIcon,
    aliases: ["mermaid", "diagram", "flowchart", "chart"],
    run: (editor) => {
      editor.chain().focus().setCodeBlock({ language: "mermaid" }).run();
    },
  },
  {
    label: "Block math",
    description: "Display math block",
    icon: BlockMathIcon,
    aliases: ["math", "equation"],
    run: (_editor, options) => options.onBlockMath(),
  },
  {
    label: "Inline math",
    description: "Formula inside a line of text",
    icon: BlockMathIcon,
    aliases: ["math", "equation", "latex"],
    run: (_editor, options) => options.onInlineMath(),
  },
  {
    label: "Horizontal rule",
    description: "Visual divider",
    icon: SeparatorIcon,
    aliases: ["divider", "separator", "hr", "line"],
    run: (editor) => {
      editor.chain().focus().setHorizontalRule().run();
    },
  },
  {
    label: "File",
    description: "Attach a file",
    icon: PaperclipIcon,
    aliases: ["attachment", "attach", "pdf", "upload"],
    run: (_editor, options) => options.onFile(),
  },
  {
    label: "Image",
    description: "Insert from file",
    icon: ImageIcon,
    aliases: ["picture", "photo", "img"],
    run: (_editor, options) => options.onImage(),
  },
  {
    label: "Table",
    description: "Insert a 3×3 table",
    icon: TableIcon,
    aliases: ["grid"],
    run: (editor) => {
      editor
        .chain()
        .focus()
        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        .run();
    },
  },
  {
    label: "Sub-page",
    description: "New page inside this one",
    icon: PageIcon,
    aliases: ["page", "subpage", "child"],
    run: (_editor, options) => options.onSubPage(),
  },
  {
    label: "Link to page",
    description: "Link to another page",
    icon: BracketsIcon,
    aliases: ["link", "wikilink", "[["],
    run: (editor) => {
      editor.chain().focus().insertContent("[[").run();
    },
  },
];

/** The slash menu, in its order. The phone toolbar's + sheet lists the same. */
export const SLASH_COMMANDS = ALL_COMMANDS.filter(
  // Android's file picker returns content:// URIs, which the asset commands
  // cannot read. The phone toolbar's Add image covers images.
  ({ label }) => !isAndroid || (label !== "File" && label !== "Image"),
);

const slashCommandPluginKey = new PluginKey("slashCommand");

const none = () => {};

export const SlashCommand = Extension.create<SlashCommandOptions>({
  name: "slashCommand",

  addOptions() {
    return {
      onBlockMath: none,
      onInlineMath: none,
      onFile: none,
      onImage: none,
      onSubPage: none,
    };
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<SlashCommandItem>({
        editor: this.editor,
        char: "/",
        pluginKey: slashCommandPluginKey,
        allowSpaces: false,
        startOfLine: true,

        allow: ({ editor }) => {
          return (
            !editor.isActive("codeBlock") && !editor.isActive("frontmatter")
          );
        },

        items: ({ query }) => {
          const q = query.toLowerCase();
          return SLASH_COMMANDS.filter(
            (item) =>
              item.label.toLowerCase().includes(q) ||
              item.description.toLowerCase().includes(q) ||
              item.aliases.some((alias) => alias.includes(q)),
          );
        },

        command: ({ editor, range, props: item }) => {
          editor.chain().focus().deleteRange(range).run();
          item.run(editor, this.options);
        },

        render: suggestionPopup(SlashCommandList),
      }),
    ];
  },
});
