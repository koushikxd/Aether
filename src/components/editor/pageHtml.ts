import { getHTMLFromFragment, type Editor } from "@tiptap/core";
import { renderToString } from "katex";
import { toast } from "sonner";
import {
  pagePath,
  withRelativeSrcs,
  type PageLocation,
} from "../../lib/assetPaths";
import { errorMessage } from "../../lib/errors";
import { plural } from "../../lib/utils";
import { readAssetBase64 } from "../../services/assets";
import { saveTextFile } from "../../services/files";

// `image/<subtype>` for extensions where the two differ.
const IMAGE_SUBTYPES: Record<string, string> = {
  jpg: "jpeg",
  svg: "svg+xml",
  tif: "tiff",
  ico: "x-icon",
};

const HTML_STYLE = `
body { max-width: 46rem; margin: 3rem auto; padding: 0 1.5rem; font: 16px/1.65 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; color: #1f2328; }
img { display: block; max-width: 100%; height: auto; margin: 1rem 0; }
a { color: #0969da; }
code { font: 0.875em ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #f3f4f6; padding: 0.15em 0.35em; border-radius: 4px; }
pre { background: #f3f4f6; padding: 1rem; border-radius: 6px; overflow-x: auto; }
pre code { padding: 0; background: none; }
blockquote { margin: 1rem 0; padding-left: 1rem; border-left: 3px solid #d0d7de; color: #59636e; }
table { border-collapse: collapse; }
th, td { border: 1px solid #d0d7de; padding: 0.4rem 0.75rem; text-align: left; }
th { background: #f6f8fa; }
mark { background: #fff3a3; color: inherit; }
[data-callout] { position: relative; margin: 1rem 0; padding: 0.75rem 1rem 0.75rem 2.75rem; border-radius: 6px; background: #f6f8fa; }
[data-callout]::before { content: attr(data-icon); position: absolute; left: 1rem; top: 0.75rem; }
[data-callout] > :first-child, [data-type="detailsContent"] > :first-child { margin-top: 0; }
[data-callout] > :last-child, [data-type="detailsContent"] > :last-child { margin-bottom: 0; }
details { margin: 1rem 0; }
summary { cursor: pointer; font-weight: 500; }
[data-type="detailsContent"] { padding: 0.5rem 0 0 1.25rem; }
ul[data-type="taskList"] { list-style: none; padding-left: 0.25rem; }
ul[data-type="taskList"] li { display: flex; gap: 0.5rem; }
ul[data-type="taskList"] li p { margin: 0; }
.frontmatter { display: none; }
`;

/**
 * The page as one HTML document: images (files in the workspace) embedded
 * as data URLs, math rendered to MathML, and file cards as links with the
 * page's relative path, since attachments cannot be embedded usefully. An
 * image that cannot be read keeps its relative path, and a web image its URL;
 * `missing` counts them.
 */
async function pageHtml(
  editor: Editor,
  location: PageLocation,
  title: string,
): Promise<{ html: Document; missing: number }> {
  const doc = editor.schema.nodeFromJSON(
    withRelativeSrcs(editor.getJSON(), location),
  );
  const html = document.implementation.createHTMLDocument(title);
  const charset = html.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  const style = html.createElement("style");
  style.textContent = HTML_STYLE;
  html.head.prepend(charset);
  html.head.append(style);
  html.body.innerHTML = getHTMLFromFragment(doc.content, editor.schema);

  let missing = 0;
  await Promise.all(
    [...html.body.querySelectorAll("img")].map(async (img) => {
      const src = img.getAttribute("src") ?? "";
      if (/^https?:/i.test(src)) {
        missing += 1;
        return;
      }
      const path = pagePath(src, location);
      if (!path) return;
      const ext = path.split(".").pop()?.toLowerCase() ?? "";
      try {
        const data = await readAssetBase64(path);
        img.setAttribute(
          "src",
          `data:image/${IMAGE_SUBTYPES[ext] ?? ext};base64,${data}`,
        );
      } catch {
        missing += 1;
      }
    }),
  );
  for (const card of html.body.querySelectorAll<HTMLElement>(
    "[data-file-card]",
  )) {
    const link = html.createElement("a");
    link.setAttribute("href", card.dataset.href ?? "");
    link.textContent = card.dataset.name ?? "";
    const paragraph = html.createElement("p");
    paragraph.append(link);
    card.replaceWith(paragraph);
  }
  for (const math of html.body.querySelectorAll<HTMLElement>("[data-latex]")) {
    math.innerHTML = renderToString(math.dataset.latex ?? "", {
      displayMode: math.dataset.type === "block-math",
      output: "mathml",
      throwOnError: false,
    });
  }
  return { html, missing };
}

function warnMissing(missing: number) {
  if (missing > 0) {
    toast.warning(
      `${plural(missing, "image")} could not be embedded and stay as links`,
    );
  }
}

/** Asks where to save `<name>.html` and writes the page there as one HTML document. */
export async function exportPageHtml(
  editor: Editor,
  location: PageLocation,
  name: string,
) {
  try {
    const { html, missing } = await pageHtml(editor, location, name);
    const markup = `<!doctype html>\n${html.documentElement.outerHTML}\n`;
    if (
      await saveTextFile(markup, name, { name: "HTML", extensions: ["html"] })
    ) {
      toast.success("HTML exported");
      warnMissing(missing);
    }
  } catch (error) {
    toast.error(errorMessage(error, "Could not export the HTML. Try again."));
  }
}

/** The page's HTML for the clipboard, with images embedded as in the export. */
export async function pageClipboardHtml(
  editor: Editor,
  location: PageLocation,
): Promise<string> {
  const { html, missing } = await pageHtml(editor, location, "");
  warnMissing(missing);
  return html.body.innerHTML;
}
