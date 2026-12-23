import { useEffect, useState } from "react";
import { EditorContent } from "@tiptap/react";
import { useTheme } from "../../context/ThemeContext";
import { errorMessage } from "../../lib/errors";
import { parentTrail } from "../../lib/pageIds";
import { readPage } from "../../services/pages";
import { usePageReader } from "../editor/usePageReader";

const SETTLE_MS = 60;
const LONGEST_PREVIEW = 6_000;

interface PreviewText {
  id: string;
  markdown: string;
  cut: boolean;
}

function startOf(content: string): Omit<PreviewText, "id"> {
  if (content.length <= LONGEST_PREVIEW) {
    return { markdown: content, cut: false };
  }
  const lineEnd = content.lastIndexOf("\n", LONGEST_PREVIEW);
  return {
    markdown: content.slice(0, lineEnd > 0 ? lineEnd : LONGEST_PREVIEW),
    cut: true,
  };
}

function PreviewBody({ id, markdown, cut }: PreviewText) {
  const { textDirection } = useTheme();
  const editor = usePageReader({
    pageId: id,
    markdown,
    label: "Page preview",
    className: "pt-1",
  });
  const trail = parentTrail(id);
  return (
    <div inert className="px-6 py-5">
      {trail && (
        <p dir="auto" className="truncate text-xs text-text-muted">
          {trail}
        </p>
      )}
      <EditorContent
        editor={editor}
        dir={textDirection}
        className="text-text [zoom:0.8] [overflow-wrap:anywhere]"
      />
      {cut && (
        <p className="pt-4 text-xs text-text-muted">
          Open the page to read the rest.
        </p>
      )}
    </div>
  );
}

export function PagePreview({ id }: { id: string }) {
  const [text, setText] = useState<PreviewText | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      readPage(id).then(
        (page) => {
          if (!current) return;
          setText({ id, ...startOf(page.content) });
          setError(null);
        },
        (err: unknown) => {
          if (current) {
            setError(errorMessage(err, "Could not read this page."));
          }
        },
      );
    }, SETTLE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [id]);

  return (
    <div
      data-page-preview={text?.id}
      className="h-full overflow-y-auto overscroll-contain rounded-lg border border-border bg-bg-secondary"
    >
      {error ? (
        <p className="px-6 py-5 text-sm text-text-muted">{error}</p>
      ) : (
        text && <PreviewBody key={text.id} {...text} />
      )}
    </div>
  );
}
