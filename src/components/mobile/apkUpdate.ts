import { getVersion } from "@tauri-apps/api/app";
import { toast } from "sonner";
import { openInBrowser } from "../editor/links";

// Drafts and prereleases never show here, so a release is final once listed
const LATEST_RELEASE =
  "https://api.github.com/repos/koushikxd/Aether/releases/latest";

/** The latest release's version and its APK, or its page if it has none. */
async function fetchLatestRelease(): Promise<{ version: string; url: string }> {
  const response = await fetch(LATEST_RELEASE, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const data: unknown = await response.json();
  if (
    typeof data !== "object" ||
    data === null ||
    !("tag_name" in data) ||
    typeof data.tag_name !== "string" ||
    !("html_url" in data) ||
    typeof data.html_url !== "string"
  ) {
    throw new Error("GitHub's release has no tag or page");
  }
  const assets: unknown[] =
    "assets" in data && Array.isArray(data.assets) ? data.assets : [];
  const apk: unknown = assets.find(
    (asset: unknown) =>
      typeof asset === "object" &&
      asset !== null &&
      "name" in asset &&
      typeof asset.name === "string" &&
      asset.name.endsWith(".apk"),
  );
  const apkUrl =
    typeof apk === "object" &&
    apk !== null &&
    "browser_download_url" in apk &&
    typeof apk.browser_download_url === "string"
      ? apk.browser_download_url
      : null;
  return {
    version: data.tag_name.replace(/^v/, ""),
    url: apkUrl ?? data.html_url,
  };
}

/** Whether `a` is a later `x.y.z` than `b`. */
function isNewer(a: string, b: string): boolean {
  const [pa, pb] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i];
  }
  return false;
}

/**
 * Android has no updater plugin, so the phone compares GitHub's latest
 * release with its own version and offers the APK, which the browser
 * downloads and Android installs.
 */
export async function showApkUpdateToast(): Promise<
  "update" | "no-update" | "offline" | "error"
> {
  let release: { version: string; url: string };
  try {
    release = await fetchLatestRelease();
  } catch (err) {
    // fetch rejects with a TypeError only when no response arrived
    if (err instanceof TypeError) return "offline";
    console.error("Update check failed:", err);
    return "error";
  }
  if (!isNewer(release.version, await getVersion())) return "no-update";
  toast(`Aether ${release.version} is available`, {
    id: "update-toast",
    description: "Download it in your browser, then open the file to install.",
    duration: Infinity,
    closeButton: true,
    action: { label: "Download", onClick: () => openInBrowser(release.url) },
  });
  return "update";
}
