import { createHandle } from "../../lib/handle";
import {
  ArchiveIcon,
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
  | "archive"
  | "about";

export const SETTINGS_TABS: {
  id: SettingsTab;
  label: string;
  icon: typeof FolderIcon;
}[] = [
  { id: "general", label: "Workspace", icon: FolderIcon },
  { id: "tools", label: "Integrations", icon: IntegrationsIcon },
  { id: "editor", label: "Appearance", icon: SwatchIcon },
  { id: "shortcuts", label: "Shortcuts", icon: KeyboardIcon },
  { id: "archive", label: "Archive", icon: ArchiveIcon },
  { id: "about", label: "About", icon: InfoIcon },
];

export const settingsTabs = createHandle<(index: number) => void>();

export const settingsSearch = createHandle<() => void>();
