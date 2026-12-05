import { useVault } from "../../context/VaultContext";
import { isInside, leafOf } from "../../lib/pageIds";

export interface PrivacyAction {
  label: "Make public" | "Make private";
  run: (() => void) | null;
  detail: string | null;
}

export function usePrivacyAction(id: string, title: string): PrivacyAction {
  const { privateRoots, isPrivate, makePrivate, makePublic } = useVault();
  if (privateRoots.has(id)) {
    return {
      label: "Make public",
      run: () => makePublic(id, title),
      detail: null,
    };
  }
  if (isPrivate(id)) {
    const root = [...privateRoots].find((r) => isInside(id, r));
    return {
      label: "Make public",
      run: null,
      detail: root
        ? `${leafOf(root)} is private, so this page is too. Make ${leafOf(root)} public instead.`
        : null,
    };
  }
  return {
    label: "Make private",
    run: () => void makePrivate([id]),
    detail: null,
  };
}
