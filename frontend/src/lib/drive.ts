import { apiUrl, pb } from "./pb";
import type { DriveFolder } from "./types";

/**
 * Aquilyn Drive, from the browser's side.
 *
 * Nothing here knows the drive's API key — that lives on the PocketBase
 * server. We ask Orbit for a presigned URL, then send the bytes straight to
 * R2. A 2 GB video never passes through Orbit's server, and the key never
 * reaches a machine we don't control.
 */

const orbit = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(apiUrl(path), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: pb.authStore.token,
      ...init?.headers,
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || `Drive request failed (${res.status})`);
  return data as T;
};

export interface DriveStatus {
  configured: boolean;
  provider?: "aquilyn_drive" | "cloudflare_r2" | "disabled";
  /** admins only — why it isn't working, and what to change */
  reason?: "ok" | "no_key" | "bad_key" | "unreachable";
  url?: string;
  key?: string; // shape only ("36 chars, aqd_ prefix"), never the key
  detail?: string;
}

/** Cheap: has the server got a key? Runs on every panel, so no network call. */
export const driveStatus = () => orbit<DriveStatus>("/api/orbit/drive/status");

/** Admin-only, and deliberately on demand — this one actually calls the drive. */
export const driveProbe = () => orbit<DriveStatus>("/api/orbit/drive/status?probe=1");

export interface AssetParent {
  content_item?: string;
  project_task?: string;
}

/** Where a file can go — plus the folder Orbit derives for this work. */
export const driveFolders = (parent?: AssetParent) => {
  const q = new URLSearchParams();
  if (parent?.content_item) q.set("content_item", parent.content_item);
  if (parent?.project_task) q.set("project_task", parent.project_task);
  const qs = q.toString();
  return orbit<{ folders: DriveFolder[]; suggested: string }>(
    `/api/orbit/drive/folders${qs ? `?${qs}` : ""}`,
  );
};

/** Either an existing folder, or a name to find-or-create on the way in. */
export type FolderTarget = { folderId?: string; folderName?: string };

/**
 * Uploads one file and links it to the Orbit record it belongs to.
 *
 * `onProgress` needs XHR — fetch still can't report upload progress, and a
 * designer sending a 400 MB cut deserves a bar rather than a spinner.
 */
export async function uploadToDrive(
  file: File,
  parent: AssetParent,
  folder: FolderTarget,
  onProgress?: (fraction: number) => void,
): Promise<{ asset: { id: string } }> {
  const mimeType = file.type || "application/octet-stream";

  const { url, r2Key } = await orbit<{ url: string; r2Key: string }>("/api/orbit/drive/presign", {
    method: "POST",
    body: JSON.stringify({ name: file.name, mimeType, ...parent }),
  });

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", mimeType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Storage rejected the upload (${xhr.status})`));
    xhr.onerror = () => reject(new Error("Upload to storage failed — check your connection."));
    xhr.send(file);
  });

  return orbit("/api/orbit/drive/confirm", {
    method: "POST",
    body: JSON.stringify({ r2Key, name: file.name, mimeType, ...folder, ...parent }),
  });
}

export const saveCarouselOrder = (contentItemId: string, ids: string[]) =>
  orbit<{ ok: boolean }>(`/api/orbit/drive/carousel-order/${encodeURIComponent(contentItemId)}`, {
    method: "PUT",
    body: JSON.stringify({ ids }),
  });

export function isCarouselImage(mime: string, name: string): boolean {
  const type = (mime || "").toLowerCase();
  return /^image\/(?:png|jpeg|webp)$/.test(type) ||
    ((!type || type === "application/octet-stream") && /\.(?:png|jpe?g|webp)$/i.test(name));
}

export const driveDownloadUrl = (assetId: string, inline = false) =>
  orbit<{ url: string }>(`/api/orbit/drive/download/${assetId}${inline ? "?inline=1" : ""}`);

export const driveShare = (assetId: string, expiresAt?: string) =>
  orbit<{ share: { url: string } }>("/api/orbit/drive/share", {
    method: "POST",
    body: JSON.stringify({ asset: assetId, expiresAt }),
  });

export const driveDelete = (assetId: string) =>
  orbit<{ ok: boolean }>(`/api/orbit/drive/asset/${assetId}`, { method: "DELETE" });

/** Folder paths for a picker — "Clients / Northwind Solar" reads better than a tree. */
export function folderPaths(folders: DriveFolder[]): { id: string; path: string }[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path = (f: DriveFolder): string => {
    const parent = f.parentId ? byId.get(f.parentId) : undefined;
    return parent ? `${path(parent)} / ${f.name}` : f.name;
  };
  return folders.map((f) => ({ id: f.id, path: path(f) })).sort((a, b) => a.path.localeCompare(b.path));
}

export const humanSize = (bytes: number) => {
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
};
