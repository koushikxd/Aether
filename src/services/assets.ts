import { invoke } from "@tauri-apps/api/core";

export async function copyImageToAssets(sourcePath: string): Promise<string> {
  return invoke("copy_image_to_assets", { sourcePath });
}

export async function copyFileToAssets(sourcePath: string): Promise<string> {
  return invoke("copy_file_to_assets", { sourcePath });
}

export async function saveClipboardImage(base64Data: string): Promise<string> {
  return invoke("save_clipboard_image", { base64Data });
}

export async function openAsset(path: string): Promise<void> {
  return invoke("open_asset", { path });
}

export async function getAssetSize(path: string): Promise<number> {
  return invoke("get_asset_size", { path });
}

export async function readAssetBase64(path: string): Promise<string> {
  return invoke("read_asset_base64", { path });
}
