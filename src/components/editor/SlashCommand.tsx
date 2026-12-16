import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { PluginKey, type EditorState } from "@tiptap/pm/state";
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
import { BLOCK_TYPES, leaveLineWithText } from "./blocks";
import { suggestionPopup } from "./popups";
import { SlashCommandList } from "./SlashCommandList";
import { inCodeBlock } from "./inCodeBlock";
import { pageLinkSuggestionPluginKey } from "./PageLinkSuggestion";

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
  ownBlock?: true;
  run: (editor: TiptapEditor, options: SlashCommandOptions) => void;
}

const ALL_COMMANDS: SlashCommandItem[] = [
  ...BLOCK_TYPES.map(
    ({
      label,
      description,
      icon,
      aliases,
      ownBlock,
      apply,
    }): SlashCommandItem => ({
      label,
      description,
      icon,
      aliases,
      ownBlock,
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
    ownBlock: true,
    run: (editor) => {
      editor.chain().focus().setCodeBlock({ language: "mermaid" }).run();
    },
  },
  {
    label: "Block math",
    description: "Display math block",
    icon: BlockMathIcon,
    aliases: ["math", "equation"],
    ownBlock: true,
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
    ownBlock: true,
    run: (editor) => {
      editor.chain().focus().setHorizontalRule().run();
    },
  },
  {
    label: "File",
    description: "Attach a file",
    icon: PaperclipIcon,
    aliases: ["attachment", "attach", "pdf", "upload"],
    ownBlock: true,
    run: (_editor, options) => options.onFile(),
  },
  {
    label: "Image",
    description: "Insert from file",
    icon: ImageIcon,
    aliases: ["picture", "photo", "img"],
    ownBlock: true,
    run: (_editor, options) => options.onImage(),
  },
  {
    label: "Table",
    description: "Insert a 3×3 table",
    icon: TableIcon,
    aliases: ["grid"],
    ownBlock: true,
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
    ownBlock: true,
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

export const SLASH_COMMANDS = ALL_COMMANDS.filter(
  ({ label }) => !isAndroid || (label !== "File" && label !== "Image"),
);

const slashCommandPluginKey = new PluginKey("slashCommand");

const none = () => {};

const isSuggesting = (key: PluginKey, state: EditorState): boolean =>
  key.getState(state)?.active === true;

function startsWord(doc: PMNode, pos: number): boolean {
  const $pos = doc.resolve(pos);
  const before = $pos.parent.textBetween(0, $pos.parentOffset, null, (leaf) =>
    leaf.type.name === "hardBreak" ? "\n" : "\ufffc",
  );
  return /(?:^|\s)$/.test(before);
}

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
        allowedPrefixes: null,

        allow: ({ editor, state, range }) => {
          const { code } = state.schema.marks;
          return (
            !inCodeBlock(editor) &&
            !state.doc.rangeHasMark(range.from, range.to, code) &&
            !isSuggesting(pageLinkSuggestionPluginKey, editor.state) &&
            startsWord(state.doc, range.from)
          );
        },

        shouldShow: ({ editor, transaction }) =>
          transaction.docChanged ||
          isSuggesting(slashCommandPluginKey, editor.state),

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
          if (item.ownBlock) leaveLineWithText(editor);
          item.run(editor, this.options);
        },

        render: suggestionPopup(SlashCommandList),
      }),
    ];
  },
});
