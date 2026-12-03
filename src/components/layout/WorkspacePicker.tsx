import { Button } from "../ui";
import { isWindows } from "../../lib/platform";
import { useChooseWorkspace } from "./useChooseWorkspace";

export function WorkspacePicker() {
  const handleSelectFolder = useChooseWorkspace();

  return (
    <div className="h-full flex flex-col bg-bg-secondary">
      {!isWindows && <div className="h-10 shrink-0" data-tauri-drag-region />}

      {/* Auto margins center the content and, unlike align-items, let it
          scroll when a short window cuts it off */}
      <div className="flex-1 min-h-0 flex overflow-y-auto">
        <div className="m-auto text-center p-8 max-w-lg select-none">
          <div
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the SVG is used as a CSS mask so it can be tinted with the theme text color, which an <img> cannot do
            role="img"
            aria-label="Stack of books"
            className="w-48 aspect-square mx-auto mb-2 opacity-40 animate-fade-in-up"
            style={{
              animationDelay: "0ms",
              backgroundColor: "var(--color-text)",
              WebkitMaskImage: "url(/books-stack.svg)",
              WebkitMaskSize: "contain",
              WebkitMaskRepeat: "no-repeat",
              WebkitMaskPosition: "center",
              maskImage: "url(/books-stack.svg)",
              maskSize: "contain",
              maskRepeat: "no-repeat",
              maskPosition: "center",
            }}
          />

          <h1
            className="text-3xl text-text font-serif mb-2 tracking-[-0.01em] animate-fade-in-up"
            style={{ animationDelay: "100ms" }}
          >
            Welcome to Aether
          </h1>
          <p
            className="text-text-muted mb-6 animate-fade-in-up"
            style={{ animationDelay: "100ms" }}
          >
            Aether is an offline-first workspace for markdown pages. Your pages
            are plain markdown files on your computer.
          </p>
          <div
            className="animate-fade-in-up"
            style={{ animationDelay: "200ms" }}
          >
            <Button onClick={handleSelectFolder} size="xl">
              Choose your workspace folder
            </Button>
          </div>

          <p
            className="mt-2 text-xs text-text-muted/60 animate-fade-in-up"
            style={{ animationDelay: "300ms" }}
          >
            You can change it later in Settings.
          </p>
        </div>
      </div>
    </div>
  );
}
