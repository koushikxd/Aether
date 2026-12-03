/**
 * The text to show for a failure. Tauri commands reject with a sentence (a
 * string); code in the app throws Error.
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (typeof error === "string" && error) return error;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function probe() { debugger; }
export const probe2 = {a:1,
 b:2}
