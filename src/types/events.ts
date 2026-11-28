/** The events the backend emits to the main window, by name, with their payloads. */
export interface BackendEvents {
  /** The file watcher saw pages change on disk. */
  "file-change": { changedIds: string[] };
  /** Another program wrote `.aether/settings.json`. */
  "settings-changed": null;
  /** An agent's git request (commit, sync) ran in the backend. */
  "git-state-changed": null;
  /** `aether open` opened this workspace path. */
  "set-workspace": string;
  /** Open this page id (CLI, drag and drop, Open With, import from a preview window). */
  "select-page": string;
  "notion-import-progress": { current: number; total: number };
}
