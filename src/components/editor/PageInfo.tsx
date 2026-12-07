import { useEffect, useState } from "react";
import { formatDateTime } from "../../lib/dates";
import * as pagesService from "../../services/pages";

interface PageInfoProps {
  pageId: string;
  modified: number;
  getText: () => string;
}

function countText(text: string) {
  return {
    words: text.split(/\s+/).filter(Boolean).length,
    characters: text.replace(/\n/g, "").length,
  };
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-6">
      <dt className="whitespace-nowrap">{label}</dt>
      <dd className="text-right whitespace-nowrap">{value}</dd>
    </div>
  );
}

export function PageInfo({ pageId, modified, getText }: PageInfoProps) {
  const [counts] = useState(() => countText(getText()));
  const [created, setCreated] = useState<number | null>();

  useEffect(() => {
    let current = true;
    pagesService.getPageInfo(pageId).then(
      (info) => current && setCreated(info.created),
      () => current && setCreated(null),
    );
    return () => {
      current = false;
    };
  }, [pageId]);

  return (
    <dl className="px-3 py-1.5 flex flex-col gap-1 text-xs text-text-muted">
      <Field label="Last modified" value={formatDateTime(modified)} />
      {created !== null && (
        <Field
          label="Created"
          value={created === undefined ? "" : formatDateTime(created)}
        />
      )}
      <Field label="Words" value={counts.words.toLocaleString()} />
      <Field label="Characters" value={counts.characters.toLocaleString()} />
    </dl>
  );
}
