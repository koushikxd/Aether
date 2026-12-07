export interface BackendEvents {
  "file-change": { changedIds: string[] };
  "settings-changed": null;
  "git-state-changed": null;
  "pages-changed": null;
  "set-workspace": string;
  "select-page": string;
  "links-not-updated": string[];
  "notion-import-progress": { current: number; total: number };
}
