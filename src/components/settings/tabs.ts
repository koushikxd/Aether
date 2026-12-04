import { createHandle } from "../../lib/handle";
import {
  FolderIcon,
  InfoIcon,
  IntegrationsIcon,
  KeyboardIcon,
  SwatchIcon,
} from "../icons";

export type SettingsTab =
  | "general"
  | "tools"
  | "editor"
  | "shortcuts"
  | "about";

/** The Settings tabs in order. Cmd plus a tab's place, 1 to 5, opens it. */
export const SETTINGS_TABS: {
  id: SettingsTab;
  label: string;
  icon: typeof FolderIcon;
}[] = [
  { id: "general", label: "Workspace", icon: FolderIcon },
  { id: "tools", label: "Integrations", icon: IntegrationsIcon },
  { id: "editor", label: "Appearance", icon: SwatchIcon },
  { id: "shortcuts", label: "Shortcuts", icon: KeyboardIcon },
  { id: "about", label: "About", icon: InfoIcon },
];

/** Shows the Settings tab at an index into SETTINGS_TABS, for the settingsTab shortcut. */
export const settingsTabs = createHandle<(index: number) => void>();

/** Focuses the Settings search, for the searchSettings shortcut. */
export const settingsSearch = createHandle<() => void>();
