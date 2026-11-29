import { invoke } from "@tauri-apps/api/core";

// Each returns the copy's path inside the workspace's `assets/`.

export async function copyImageToAssets(sourcePath: string): Promise<string> {
  return invoke("copy_image_to_assets", { sourcePath });
}

export async function copyFileToAssets(sourcePath: string): Promise<string> {
  return invoke("copy_file_to_assets", { sourcePath });
}

/** `base64Data` is the image without its `data:image/...;base64,` prefix. */
export async function saveClipboardImage(base64Data: string): Promise<string> {
  return invoke("save_clipboard_image", { base64Data });
}

/** Opens an asset in the OS's default app for its type. */
export async function openAsset(path: string): Promise<void> {
  return invoke("open_asset", { path });
}

/** Size in bytes. */
export async function getAssetSize(path: string): Promise<number> {
  return invoke("get_asset_size", { path });
}

/** An image in the workspace, by its path relative to it, as base64. */
export async function readAssetBase64(path: string): Promise<string> {
  return invoke("read_asset_base64", { path });
}
