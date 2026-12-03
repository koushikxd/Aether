import { getVersion } from "@tauri-apps/api/app";
import { toast } from "sonner";
import { openInBrowser } from "../editor/links";

const REPO = "https://api.github.com/repos/koushikxd/Aether";
// Android releases are tagged android-vX.Y.Z apart from desktop's vX.Y.Z,
// and desktop's release holds GitHub's "Latest" for its updater.
const TAG_PREFIX = "android-v";

/** The newest Android tag's version, by version rather than name order. */
async function fetchNewestTag(): Promise<string | null> {
  const response = await fetch(`${REPO}/git/matching-refs/tags/${TAG_PREFIX}`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const refs: unknown = await response.json();
  if (!Array.isArray(refs)) throw new Error("GitHub's tag list is not a list");
  const versions = refs.flatMap((ref: unknown) =>
    typeof ref === "object" &&
    ref !== null &&
    "ref" in ref &&
    typeof ref.ref === "string" &&
    /^refs\/tags\/android-v\d+\.\d+\.\d+$/.test(ref.ref)
      ? [ref.ref.slice(`refs/tags/${TAG_PREFIX}`.length)]
      : [],
  );
  return versions.reduce<string | null>(
    (newest, v) => (newest === null || isNewer(v, newest) ? v : newest),
    null,
  );
}

/**
 * The newest Android release's version and its APK, or its page if it has
 * none. Null when there is none, or when its release is still a draft:
 * release-please tags drafts, and GitHub hides them from anonymous requests.
 */
async function fetchLatestRelease(): Promise<{
  version: string;
  url: string;
} | null> {
  const version = await fetchNewestTag();
  if (version === null) return null;
  const response = await fetch(
    `${REPO}/releases/tags/${TAG_PREFIX}${version}`,
    { headers: { Accept: "application/vnd.github+json" } },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const data: unknown = await response.json();
  if (
    typeof data !== "object" ||
    data === null ||
    !("html_url" in data) ||
    typeof data.html_url !== "string"
  ) {
    throw new Error("GitHub's release has no page");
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
  return { version, url: apkUrl ?? data.html_url };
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
 * Android has no updater plugin, so the phone compares GitHub's newest
 * Android release with its own version and offers the APK, which the browser
 * downloads and Android installs.
 */
export async function showApkUpdateToast(): Promise<
  "update" | "no-update" | "offline" | "error"
> {
  let release: { version: string; url: string } | null;
  try {
    release = await fetchLatestRelease();
  } catch (err) {
    // fetch rejects with a TypeError only when no response arrived
    if (err instanceof TypeError) return "offline";
    console.error("Update check failed:", err);
    return "error";
  }
  if (release === null || !isNewer(release.version, await getVersion())) {
    return "no-update";
  }
  toast(`Aether ${release.version} is available`, {
    id: "update-toast",
    description: "Download it in your browser, then open the file to install.",
    duration: Infinity,
    closeButton: true,
    action: { label: "Download", onClick: () => openInBrowser(release.url) },
  });
  return "update";
}
