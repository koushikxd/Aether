# The editor and the markdown it writes

The workspace belongs to the user, so the editor writes markdown other apps read, and opening and saving a page changes nothing. These decisions cover TipTap and ProseMirror behavior and the serializer.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/git/conflict_markers.rs`

- git/conflict_markers.rs first_outside_code ignores the ======= separator, because in markdown a lone ======= line is a setext heading underline, and ignores fenced code.

## `src-tauri/src/notion_import.rs`

- `notion_import::escape` escapes text the way the editor's markdown serializer does: only characters that would otherwise read as markup, plus a character at either end that may touch markup next to it. Matching the serializer keeps an imported page unchanged when it is first opened and saved. The texts both must leave alone live in `tests/fixtures/plain-text-round-trip.json`, which the Rust escape test and `tests/e2e/round-trip.spec.ts` both run.
- `notion_import::is_autolink` writes a link as a bare URL or email only when the editor would write it that way: the text is an http, https, or www URL equal to the href, or an email matching a `mailto:` href. Otherwise the link stays `[text](href)`, so the first save in the editor changes nothing.
- `notion_import::join_blocks` separates blocks with blank lines and adds nothing after the last one, as the editor writes a page.
- `notion_import::markdown_table` pads columns to their widest cell measured in UTF-16 code units, as JavaScript counts string length, so tables match what the editor's serializer writes and survive a first save unchanged.
- `notion_import::inline_code` writes a CommonMark code span fenced by one more backtick than the longest run inside, and pads a space inside each end when the code starts or ends with a backtick or is space-wrapped, so the edge does not merge with the fence or lose a space.

## `src-tauri/src/pages.rs`

- `pages::create_from_template` writes an empty file when the template title is "Untitled", because the editor shows "Untitled" as a placeholder over an empty page and leaves it out of the markdown, so the file name and the first save already agree.

## `src-tauri/src/pages/text.rs`

- `pages::text::is_effectively_empty` treats the no-break space and byte-order mark as whitespace, because pasted text carries them and a title of only those characters must count as empty (Untitled).

## `src-tauri/src/relink.rs`

- `relink::encode` percent-encodes whitespace and `%<>()#?` in link destinations, the same set `src/lib/assetPaths.ts` encodes in the editor, so links written by a relink match what the editor writes and survive a save unchanged.
- `relink::CodeFence` tracks fenced code blocks as CommonMark reads them: three or more backticks or tildes open a fence (also inside a blockquote), and a run of the same character at least as long with nothing after it closes it. A backtick fence's info string cannot contain backticks, so a line of three backticks followed by an info string that holds another backtick is inline code and opens no fence; links inside fences are never rewritten.
- `relink::escape_attribute` escapes `&`, `"`, and `<` in HTML attribute values exactly as `src/components/editor/ResizableImage.ts` does when it saves an `<img>`, so a rewritten `src` matches what the editor writes.

## `src-tauri/src/tests.rs`

- The editor's ResizableImage extension saves a resized image as an `<img width>` tag with its src HTML-escaped (escapeAttribute), so link rewriting on page moves in Rust must handle HTML-escaped image paths like `R&amp;D.png`.

## `src/components/actions/useAppActions.tsx`

- useAppActions registers a no-op `tab` action so Tab never moves focus in the main view. TipTap handles Tab for indenting before the window listener sees the event, so swallowing it here does not break indentation.

## `src/components/ai/AiResponseToast.tsx`

- The italic pattern in AiResponseToast matches `*text*` or `_text_` but not `**` or `__`, and, as in CommonMark, treats an underscore inside a word (snake_case, URLs) as plain text rather than emphasis.

## `src/components/editor/Callout.tsx`

- In src/components/editor/Callout.tsx, ICON_TITLE treats a callout title that starts with one emoji and a space, or is only an emoji, as the callout's icon (`> [!tip] 🔥 Hot take`). The icon is stored inside the Obsidian callout title, so other markdown apps still read a valid callout.
- In src/components/editor/Callout.tsx, the Callout node stores callouts as Obsidian-style `> [!type]` blocks. Every `[!type]` callout is kept as a callout with its type, fold sign, and title unchanged on save; an emoji leading the title becomes the icon, and a picked icon is written before the rest of the title.
- In src/components/editor/Callout.tsx, the callout markdownTokenizer includes the following `>` lines and also lazy lines without `>` that continue the last paragraph, matching how CommonMark reads a plain blockquote. A callout therefore ends exactly where another markdown app would end the quote.

## `src/components/editor/CodeBlockView.tsx`

- In src/components/editor/CodeBlockView.tsx, the language select adds an option for the block's current language when it is not in SUPPORTED_LANGUAGES (for example terraform). Without it the select would show a different value for a fence language that has no syntax colors.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, the editor reads the current page id, workspace, pages context, and tabs through useLatest refs because TipTap extensions and listeners are set up once when the editor is created. Reading props directly would see stale values.

## `src/components/editor/clipboard.ts`

- `clipboardText` puts plain text on the clipboard, not markdown, because other apps show the syntax as is. Markdown comes from the Markdown source, or from Copy as Markdown.
- `handlePaste` leaves HTML with `data-pm-slice`, which the editor itself copied, to ProseMirror. The plain text beside it no longer holds the formatting.
- `handlePaste` does not turn markdown into blocks when the caret is in a code block. ProseMirror then pastes the plain text, so a list or heading pasted into code stays code.
- `allowLineCut` cancels `beforecut`, because WebKit does not fire `cut` for an empty selection otherwise.

## `src/components/editor/FileCard.tsx`

- In src/components/editor/FileCard.tsx, a FileCard is stored in markdown as a paragraph holding only a link into assets/, and href holds the display URL that assetPaths maps to and from the stored path. Cards are created only from such links, which assetPaths checks point into assets/; the node deliberately has no parseHTML, because a data-href in HTML could otherwise open any file on disk. The one exception is a paste: its clipboardParser accepts a card only when `isFileAsset` says the href points into this workspace's assets/.

## `src/components/editor/MathExtensions.ts`

- In src/components/editor/MathExtensions.ts, INLINE_MATH follows Pandoc's $...$ rules: no whitespace just inside either $, no $$, and no digit right after the closing $, so "$5 and $10" stays text, and \$ inside a formula does not close it.
- In src/components/editor/MathExtensions.ts, AetherInlineMath removes the stock input rules, because TipTap's inline math rule turns typed $$x$$ into inline math instead of leaving it for block math.
- In src/components/editor/MathExtensions.ts, the EscapedDollar mark keeps the backslash of \$ when the page is saved. As plain text the $ would be written bare and could reopen as inline math.

## `src/components/editor/ResizableImage.ts`

- In src/components/editor/ResizableImage.ts, images resize from side handles and a resized image is saved as `<img ... width>` HTML, since markdown has no width syntax. Its markdownTokenizer also reads an `<img>` inside a line of text as an image, like ![](...), instead of dropping it as inline HTML the schema has no inline node for.

## `src/components/editor/Title.ts`

- In src/components/editor/Title.ts, the Title extension keeps an H1 title at the top of every page, as Notion does, inserting one without adding to history. An empty title shows an Untitled placeholder and is left out of the markdown (withoutEmptyTitle), so a page without a heading opens and saves unchanged.

## `src/components/editor/Toggle.ts`

- src/components/editor/Toggle.ts stores the toggle block (TipTap's details nodes) as an HTML `<details>` element with a `<summary>` and a markdown body, because GitHub and Obsidian both render that form.
- In src/components/editor/Toggle.ts, the toggle keeps the `<summary>` source and the open attribute as written (summaryHtml, openInSource). renderMarkdown writes the original summary HTML back when its text is unchanged, so a hand-written toggle saves unchanged even though the editor shows the title as plain text.
- In src/components/editor/Toggle.ts, ToggleSummary allows no marks, because the `<summary>` element holds no markdown and formatting in it could not be saved.
- In src/components/editor/Toggle.ts, wrapInToggle makes the first selected block's text the toggle's title and the rest its body. If the plain-text title would lose parts of that block, such as inline math atoms or links, the block goes into the body whole instead.

## `src/components/editor/blocks.tsx`

- In src/components/editor/blocks.tsx, BlockType.apply does not clear the block first. turnInto calls clearNodes before apply so Turn into resets the block to paragraphs, while the slash menu (SlashCommand.tsx) calls apply directly on the block where `/` was typed, so the new block stays inside its list, quote, or callout.
- In src/components/editor/blocks.tsx, leaveLineWithText moves the caret to a new line below before a slash menu item marked `ownBlock` is inserted on a line with text. Inserted at the caret, a table or rule would split the sentence in two, and a code block would turn the sentence into code. The new line stays in the same list item, quote, or callout, but goes below a table, whose cells hold only text.
- In src/components/editor/blocks.tsx, BLOCK_TYPES lists wrapper types (lists, quote, callout, toggle) after the textblock types they contain. currentBlockType takes the last active entry, so this order makes it report the innermost type the selection is in.
- In src/components/editor/blocks.tsx, ownRange widens a block's range to its parent while the parent has only that one child. Moving or deleting the only item of a list takes the list with it, so no empty list wrapper is left behind.
- In src/components/editor/blocks.tsx, planMove wraps a list item in a new list of its original type and attributes when it is dropped where a bare list item cannot go. A bullet or numbered item dragged out of its list keeps its list type.

## `src/components/editor/extensions.ts`

- In src/components/editor/extensions.ts, the codeBlock renderMarkdown uses a fence one backtick longer than the longest backtick run in the code (at least three). TipTap's default always writes a three-backtick fence, which a line of three backticks inside the code would end, corrupting the page.
- In src/components/editor/extensions.ts, AetherMarkdown replaces the markdown manager's encodeTextForMarkdown in onBeforeCreate. TipTap escapes every _ * [ ] ~ and &, which would rewrite hand-written snake_case, Q&A, and bare URLs on every save, and it has no option to turn this off, so Aether escapes only text that would read as markup (escapeMarkdownText).
- In src/components/editor/extensions.ts, the replacement encodeTextForMarkdown returns the text unchanged whenever TipTap's own encoder would, which is how code text is detected. Code must be written as is, never escaped.
- In src/components/editor/PageLinkSuggestion.tsx, the `[[` picker inserts a relative markdown link to the picked page, the same link the phone's Link to page inserts, not a `[[wikilink]]`. A relative link names one page by path, so two pages with the same title cannot be confused, renames and moves rewrite it (relink.rs), and other markdown apps open it. `[[wikilinks]]` already in a page still load and open.
- A `[[wikilink]]` names the text up to the first `]]` on its line that is not followed by another `]`, so `[[Page [v2]]]` names `Page [v2]`, and a `[[` inside it is part of the title: `[[Plan [[v2]]]` names `Plan [[v2]`. A scan for links resumes after the `]]` of the one it found. The editor's tokenizer in src/components/editor/Wikilink.ts and `vault::wikilinks`, which refuses a commit while a public page links to a private one, apply the same rule; if they differed, a link the editor opens could slip past the commit check.
- In src/components/editor/extensions.ts, AetherLink.renderMarkdown writes a link whose text is its own URL (isAutolink) as the bare text. A bare URL in markdown reads back as a link, so saving it as [url](url) would change the user's file on every save.
- `editorMarkdown` in src/components/editor/markdown.ts drops empty paragraphs at the end of the document before serializing. TipTap's trailing node keeps an empty paragraph after a page's last block when that block is not a paragraph, and serializing it would add blank lines that markdown cannot hold, so every save of a page ending in a list, table, or heading changed the file.
- In src/components/editor/extensions.ts, AetherTable.renderMarkdown trims the leading and trailing newline that TipTap's renderTableToMarkdown adds around a table, so opening and saving a page does not add blank lines.
- In src/components/editor/extensions.ts, Divider writes a horizontal rule inside a list item as `***`. List items join their blocks with one newline, and `---` right under a line of text reads back as a heading underline, so the rule was lost on the next open. The Notion importer (`in_list_item` in src-tauri/src/notion_import.rs) writes the same.
- In src/components/editor/extensions.ts, readEmptyFirstItems hands marked a list whose first item has an empty first line without the spaces after its marker. marked reads `-` and then a new line as a list but not `- ` and then a new line, which is what the editor writes for an item that starts with a toggle, so the whole list reopened as plain text.
- In src/components/editor/extensions.ts, NumberedList leaves a list to marked, which also reads bullets, when every line is indented to its number, as the editor writes it. TipTap's own reader for numbered lists takes a table or toggle under an item's text as more text, and leaves one space too many on code, so code grew a space with every save. TipTap's reader still takes the lists marked would read differently from before: sub-lists indented by two spaces, `a.` and `i.` markers, `1. # text`, and double blank lines between numbers.
- In src/components/editor/extensions.ts, ToDoList never reads a line starting with `|` as more of a to-do's text. TipTap checks one line at a time, and a table's first row alone looks like text, so a table in a to-do reopened as text.
- In src/components/editor/extensions.ts, useEditorExtensions builds the extension list once with useState and reads its options only on the first render. Callbacks passed in must reach current state through refs, or they will see stale values.

## `src/components/editor/findReplace.ts`

- In src/components/editor/findReplace.ts, replaceAll applies replacements from the last match to the first in one transaction, so earlier match positions stay valid when replacement text has a different length.

## `src/components/editor/links.ts`

- In src/components/editor/links.ts, PageLinkBlocks shows a paragraph that holds only a link to a .md page as a Notion-style page block using a node decoration, not a new node type. The markdown on disk stays a plain relative link that other apps read.

## `src/components/editor/markdown.ts`

- In src/components/editor/markdown.ts, editorMarkdown replaces the &nbsp; or &#160; entities TipTap writes for empty paragraphs and empty table cells with a space, only when they stand alone before a cell border or line end. Hand-written entities elsewhere, such as inside `<summary>`, are kept.
- In src/components/editor/markdown.ts, escapeMarkdownText escapes only characters that would otherwise read as markup, so text another app wrote (snake_case, Q&A, C:\Users) saves unchanged. A character at either end of a text node may touch markup in the neighboring node, so it is escaped.
- In src/components/editor/markdown.ts, escapeMarkdownText leaves an underscore unescaped when it sits between two letters or digits, because in CommonMark an intraword underscore never starts or ends emphasis.
- In src/components/editor/markdown.ts, escapeMarkdownText escapes a backslash only when it is followed by ASCII punctuation or ends the text, because in CommonMark a backslash before any other character is literal.
- In src/components/editor/markdown.ts, escapeMarkdownText writes < as &lt; only when followed by a letter, /, !, ? or nothing, since only those forms can open inline HTML. Other < characters, such as in a < b, stay as typed.
- In src/components/editor/markdown.ts, escapeMarkdownText writes > as &gt; only at the start of the text or of a line, where it would start a blockquote.

## `src/components/editor/marks.ts`

- src/components/editor/marks.ts writes highlight as `<mark>` and text color as `<span style="color: ...">`, because markdown has no syntax for them and other markdown apps keep and render inline HTML.
- In src/components/editor/marks.ts, inlineHtmlTokenizer parses `<tag ...>`inline markdown`</tag>` and skips backslash escapes and code spans when looking for the closing tag, so a `</mark>` inside code or escaped does not end the mark early.
- In src/components/editor/marks.ts, MarkHighlight writes highlights as `<mark>` instead of TipTap's ==text== syntax, because `<mark>` is what both Obsidian and GitHub render.

## `src/lib/assetPaths.ts`

- src/lib/assetPaths.ts keeps image, attachment, and page link paths in markdown relative to the page's own folder (`../../assets/x.png` for page `a/b/Page`), so other apps can read the files. The editor needs Tauri `convertFileSrc` display URLs instead, and only files inside the workspace are converted.
- In src/lib/assetPaths.ts, `UNSAFE_IN_LINK` lists the characters that end or break a markdown link destination (whitespace, `%`, `<`, `>`, parentheses, `#`, `?`), and `relativeTo` percent-encodes them so written links parse in other markdown apps.
- In src/lib/assetPaths.ts, `withFileCards` turns a paragraph holding only a link, without a title, to a non-image file directly in `assets/` into a file card node. File cards are stored as that plain markdown link so other apps read them as ordinary links.

- Copy link to heading puts `[Setup](file:///.../Page.md#setup)` on the clipboard, and `withRelativeHeadingLinks` makes it relative on paste. A relative link would only work in pages of one folder, and the copying page cannot know where it will be pasted. The file URL also opens outside Aether. A link to another workspace is left as it is.

## `src/lib/shortcuts.ts`

- In src/lib/shortcuts.ts, `duplicateBlock` has no keys and only appears in the shortcut list, because the editor's own TipTap `Mod-d` keyboard binding in src/components/editor/blocks.tsx handles it.

## `tests/e2e/app.ts`

- AetherApp.editorSelection in tests/e2e/app.ts reads the selection from the TipTap editor state. ProseMirror takes in DOM selection changes asynchronously, so specs wait for this to match before acting on a new selection, including one moved by arrow keys.
- Test helpers in tests/e2e/app.ts reach the TipTap Editor through the .editor property that TipTap sets on the .ProseMirror element, since the app exposes no other handle to the editor.

## `tests/e2e/round-trip.spec.ts`

- Opening and saving a page must leave markdown other apps write unchanged; tests/e2e/round-trip.spec.ts lists such cases (bare URLs, underscores, ampersands, tables, lists) and checks each survives an open and save byte for byte.
- The editor's serializer pads table cells to column width, so the table case in tests/e2e/round-trip.spec.ts is written padded; an unpadded table would be rewritten on save.

## `tests/e2e/svg-preview.spec.ts`

- In preview mode CodeBlockView in src/components/editor/CodeBlockView.tsx keeps the code source in the DOM inside a hidden wrapper so TipTap keeps tracking the content; a `<pre>` directly under .code-block-wrapper therefore means the source view is showing.
