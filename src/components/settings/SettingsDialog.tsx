import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { SearchIcon, XIcon } from "../icons";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
  Button,
} from "../ui";
import { KeyboardKey } from "../shortcuts/KeyboardKey";
import { GeneralSettingsSection } from "./GeneralSettingsSection";
import { AppearanceSettingsSection } from "./EditorSettingsSection";
import { ShortcutsSettingsSection } from "./ShortcutsSettingsSection";
import { AboutSettingsSection } from "./AboutSettingsSection";
import { ToolsSettingsSection } from "./ToolsSettingsSection";
import { mod } from "../../lib/platform";
import {
  SETTINGS_TABS,
  settingsSearch,
  settingsTabs,
  type SettingsTab,
} from "./tabs";
import { searchSettings, type SettingsSection } from "./search";
import { useProvideHandle } from "../../lib/handle";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

const isField = (target: EventTarget | null): target is HTMLElement =>
  target instanceof HTMLElement &&
  (target.tagName === "INPUT" || target.tagName === "TEXTAREA");

/**
 * Closing Settings removes a focused field without a blur, so a field that
 * saves on blur would drop what was typed. Blurring it first saves it.
 */
export function blurSettingsField() {
  const focused = document.activeElement;
  if (isField(focused) && focused.closest("[data-settings-content]")) {
    focused.blur();
  }
}

export function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  // Radix returns focus to a trigger, and the shortcut that opens this has none
  const returnFocusRef = useRef<HTMLElement | null>(null);
  return (
    <AlertDialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <AlertDialogContent
        ref={contentRef}
        // A plain dialog: Settings asks nothing, unlike an alert
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Radix renders the div and manages its focus and layering, which a native <dialog> would fight
        role="dialog"
        aria-describedby={undefined}
        onOverlayClick={onClose}
        onOpenAutoFocus={(e) => {
          const active = document.activeElement;
          returnFocusRef.current =
            active instanceof HTMLElement ? active : null;
          // The dialog itself rather than the search field, so "/" and the
          // tab shortcuts work as soon as it opens
          e.preventDefault();
          contentRef.current?.focus();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          // What closed Settings, such as the command menu, may have focus
          if (document.activeElement === document.body) {
            returnFocusRef.current?.focus();
          }
        }}
        onEscapeKeyDown={(e) => {
          // A held Esc that closed a dialog over Settings keeps repeating
          if (e.repeat) {
            e.preventDefault();
            return;
          }
          // Esc in a field leaves the field; the next Esc closes Settings
          if (isField(e.target)) {
            e.preventDefault();
            contentRef.current?.focus();
          }
        }}
        className="max-w-5xl h-[min(760px,calc(100dvh-4rem))] p-0 gap-0 rounded-xl overflow-hidden flex focus:outline-none"
      >
        <SettingsBody />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function SettingsBody() {
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  // The section a search result opened, which the content scrolls to. The
  // id remounts the content, so picking the same section again scrolls too.
  const [jump, setJump] = useState<{ title: string; id: number } | null>(null);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const showTab = useCallback((tab: SettingsTab) => {
    setActiveTab(tab);
    setJump(null);
  }, []);
  const showTabAt = useCallback(
    (index: number) => {
      const tab = SETTINGS_TABS[index];
      if (tab) showTab(tab.id);
    },
    [showTab],
  );
  useProvideHandle(settingsTabs, showTabAt);
  const focusSearch = useCallback(() => searchRef.current?.focus(), []);
  useProvideHandle(settingsSearch, focusSearch);

  const openSection = (section: SettingsSection) => {
    setActiveTab(section.tab);
    setJump((prev) => ({ title: section.title, id: (prev?.id ?? 0) + 1 }));
    setQuery("");
  };

  const scrollToJump = useCallback(
    (content: HTMLDivElement | null) => {
      if (!content || !jump) return;
      const heading = Array.from(content.querySelectorAll("h2")).find(
        (h) => h.textContent === jump.title,
      );
      heading?.scrollIntoView({ block: "start" });
    },
    [jump],
  );

  const results = query.trim() ? searchSettings(query) : null;

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && results?.[0]) {
      e.preventDefault();
      openSection(results[0]);
    } else if (e.key === "Escape") {
      setQuery("");
    }
  };

  return (
    <>
      <AlertDialogTitle className="sr-only">Settings</AlertDialogTitle>
      <div className="w-60 shrink-0 bg-bg-secondary border-r border-border flex flex-col select-none">
        <label className="flex items-center gap-2 h-10 mx-2 mt-2 px-3 rounded-lg text-text-muted cursor-text">
          <SearchIcon className="w-4.5 h-4.5 stroke-[1.5] shrink-0" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search"
            aria-label="Search settings"
            className="flex-1 min-w-0 bg-transparent text-sm text-text placeholder:text-text-muted outline-none"
          />
          <KeyboardKey keyLabel="/" />
        </label>

        <nav className="flex-1 overflow-y-auto p-2 flex flex-col gap-1">
          {results
            ? results.map((section, index) => {
                const tab = SETTINGS_TABS.find((t) => t.id === section.tab);
                return (
                  <Button
                    key={`${section.tab}:${section.title}`}
                    onClick={() => openSection(section)}
                    // The first result is what Enter opens
                    variant={index === 0 ? "secondary" : "ghost"}
                    size="sm"
                    className="justify-between gap-2.5 h-10 pr-3.5"
                  >
                    <span className="truncate">{section.title}</span>
                    <span className="text-xs text-text-muted shrink-0">
                      {tab?.label}
                    </span>
                  </Button>
                );
              })
            : SETTINGS_TABS.map((tab, index) => {
                const Icon = tab.icon;
                return (
                  <Button
                    key={tab.id}
                    onClick={() => showTab(tab.id)}
                    variant={activeTab === tab.id ? "secondary" : "ghost"}
                    size="sm"
                    className="justify-between gap-2.5 h-10 pr-3.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="w-4.5 h-4.5 stroke-[1.5]" />
                      {tab.label}
                    </div>
                    <div className="text-xs text-text-muted">
                      <span className="mr-0.5">{mod}</span>
                      {index + 1}
                    </div>
                  </Button>
                );
              })}
          {results?.length === 0 && (
            <p className="px-3 py-2 text-sm text-text-muted">
              No settings match
            </p>
          )}
        </nav>
      </div>

      <div className="relative flex-1 min-w-0 flex flex-col">
        <AlertDialogCancel
          aria-label="Close"
          className="absolute top-3 right-3 z-10 p-1 h-auto border-0 bg-transparent text-text-muted hover:text-text hover:bg-bg-muted"
        >
          <XIcon className="w-4.5 h-4.5" />
        </AlertDialogCancel>
        {/* Keyed so scroll resets on a tab change and a search jump */}
        <div
          key={`${activeTab}:${jump?.id ?? 0}`}
          ref={scrollToJump}
          data-settings-content
          className="flex-1 overflow-auto scrollbar-gutter-stable [&_h2]:scroll-mt-6"
        >
          <div className="w-full max-w-3xl mx-auto px-8 pb-6">
            {activeTab === "general" && <GeneralSettingsSection />}
            {activeTab === "tools" && <ToolsSettingsSection />}
            {activeTab === "editor" && <AppearanceSettingsSection />}
            {activeTab === "shortcuts" && <ShortcutsSettingsSection />}
            {activeTab === "about" && <AboutSettingsSection />}
          </div>
        </div>
      </div>
    </>
  );
}
