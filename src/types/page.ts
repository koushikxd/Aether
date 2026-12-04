export interface PageMetadata {
  id: string;
  title: string;
  preview: string;
  modified: number;
}

export interface Page {
  id: string;
  title: string;
  content: string;
  path: string;
  modified: number;
}

export interface PageInfo {
  created: number | null;
}

export interface BackendSettings {
  gitEnabled: boolean | null;
  pinnedPageIds: string[] | null;
  pageOrder: PageOrder | null;
  defaultPageName: string | null;
  ignoredPatterns: string[] | null;
}

export type Settings = BackendSettings & Record<string, unknown>;

export type PageOrder = Record<string, number>;
