import { shortcutCategories } from "../../lib/shortcuts";
import { SETTINGS_TABS, type SettingsTab } from "./tabs";

export interface SettingsSection {
  tab: SettingsTab;
  title: string;
  keywords: string;
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    tab: "general",
    title: "Workspace",
    keywords: "folder location path change open",
  },
  {
    tab: "general",
    title: "Keep sidebar in sync",
    keywords: "reveal follow expand tree scroll page",
  },
  {
    tab: "general",
    title: "Search history",
    keywords: "command menu ranking recent frecency clear forget reset",
  },
  {
    tab: "general",
    title: "Export and Import",
    keywords: "zip backup notion",
  },
  {
    tab: "general",
    title: "Version Control",
    keywords: "git remote sync commit push pull github ssh tracking",
  },
  {
    tab: "general",
    title: "Private Pages",
    keywords: "encrypt encryption key vault secret",
  },
  {
    tab: "general",
    title: "Default Page Name",
    keywords: "new page title template untitled date counter",
  },
  {
    tab: "general",
    title: "Ignored Folders",
    keywords: "exclude hide node_modules patterns",
  },
  {
    tab: "tools",
    title: "AI Providers",
    keywords: "edit with ai claude code openai codex opencode ollama",
  },
  {
    tab: "tools",
    title: "CLI Tool",
    keywords: "aether command line terminal path install",
  },
  {
    tab: "tools",
    title: "Agent Skill",
    keywords: "ai agents claude codex install",
  },
  {
    tab: "editor",
    title: "Theme",
    keywords: "light dark system mode custom colors",
  },
  {
    tab: "editor",
    title: "Typography",
    keywords:
      "font size bold weight line height text direction right to left rtl page width interface zoom reset appearance",
  },
  ...shortcutCategories.map((category): SettingsSection => ({
    tab: "shortcuts",
    title: category.title,
    keywords: `keyboard keys ${category.rows.map((row) => row.description).join(" ")}`,
  })),
  {
    tab: "archive",
    title: "Archive",
    keywords: "deleted pages trash bin restore undo delete days empty",
  },
  {
    tab: "about",
    title: "Version",
    keywords: "update check for updates release",
  },
  {
    tab: "about",
    title: "About Aether",
    keywords: "github feedback issues open source",
  },
];

export function searchSettings(query: string): SettingsSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const phrase = words.join(" ");
  const matches = SETTINGS_SECTIONS.filter((section) => {
    const tab = SETTINGS_TABS.find((t) => t.id === section.tab)?.label ?? "";
    const text = `${section.title} ${tab} ${section.keywords}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const inTitle = (section: SettingsSection) =>
    section.title.toLowerCase().includes(phrase);
  return [
    ...matches.filter(inTitle),
    ...matches.filter((section) => !inTitle(section)),
  ];
}
