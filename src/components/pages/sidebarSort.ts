import type {
  PageSort,
  PageSortBy,
  PinnedSort,
  PinnedSortBy,
  SortDirection,
} from "../../lib/pageTree";
import { BY_DATE_PINNED, MANUAL } from "../../lib/pageTree";

export interface SortOption<By extends string> {
  by: By;
  label: string;
}

export const PAGE_SORTS: readonly SortOption<PageSortBy>[] = [
  { by: "manual", label: "Manual" },
  { by: "name", label: "Name" },
  { by: "created", label: "Created" },
  { by: "modified", label: "Last edited" },
];

export const PINNED_SORTS: readonly SortOption<PinnedSortBy>[] = [
  { by: "pinned", label: "Date pinned" },
  { by: "name", label: "Name" },
  { by: "created", label: "Created" },
  { by: "modified", label: "Last edited" },
];

const DIRECTIONS: readonly SortDirection[] = ["asc", "desc"];

export function directionLabels(by: string): Record<SortDirection, string> {
  return by === "name"
    ? { asc: "A to Z", desc: "Z to A" }
    : { asc: "Oldest first", desc: "Newest first" };
}

export function firstDirection(by: string): SortDirection {
  return by === "created" || by === "modified" ? "desc" : "asc";
}

function isOneOf<T extends string>(
  options: readonly T[],
  value: unknown,
): value is T {
  return options.some((option) => option === value);
}

function sortParser<By extends string>(
  options: readonly SortOption<By>[],
  fallback: { by: By; direction: SortDirection },
) {
  const fields = options.map((option) => option.by);
  return (saved: unknown): { by: By; direction: SortDirection } => {
    if (typeof saved !== "object" || saved === null) return fallback;
    const by: unknown = "by" in saved ? saved.by : undefined;
    const direction: unknown =
      "direction" in saved ? saved.direction : undefined;
    return isOneOf(fields, by) && isOneOf(DIRECTIONS, direction)
      ? { by, direction }
      : fallback;
  };
}

export const parsePageSort: (saved: unknown) => PageSort = sortParser(
  PAGE_SORTS,
  MANUAL,
);

export const parsePinnedSort: (saved: unknown) => PinnedSort = sortParser(
  PINNED_SORTS,
  BY_DATE_PINNED,
);
