export function KeyboardKey({ keyLabel }: { keyLabel: string }) {
  return (
    <kbd className="text-xs px-1.5 py-0.5 rounded-md bg-bg-muted text-text min-w-6.5 inline-flex items-center justify-center">
      {keyLabel}
    </kbd>
  );
}

/** One key cap per key of a shortcut, such as ⌘ ⇧ F. */
export function KeyCaps({ caps }: { caps: string[] }) {
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {caps.map((cap) => (
        <KeyboardKey key={cap} keyLabel={cap} />
      ))}
    </div>
  );
}
