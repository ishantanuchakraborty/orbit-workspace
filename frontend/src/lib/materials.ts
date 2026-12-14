import { apiUrl, pb } from "./pb";

export interface PostMaterial {
  id: string;
  kind: "file" | "link";
  name: string;
  link_url?: string;
  size: number;
  uploaded_by: string;
}

async function request<T>(postId: string, suffix: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(apiUrl(`/api/orbit/materials/${encodeURIComponent(postId)}${suffix}`), {
    method,
    headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.message || `Materials request failed (${res.status}).`);
  return json as T;
}

export function safeMaterialUrl(value: string, storage = false): URL {
  const url = new URL(value);
  const local = storage && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  if (url.username || url.password || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("This link is not a valid secure URL.");
  }
  return url;
}

export async function uploadMaterial(postId: string, file: File, progress: (value: number) => void) {
  const mimeType = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(file.type) ? file.type : "application/octet-stream";
  const { url, ticket } = await request<{ url: string; ticket: string }>(postId, "/presign", "POST", { name: file.name, mimeType });
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", safeMaterialUrl(url, true));
    xhr.setRequestHeader("Content-Type", mimeType);
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) progress(event.loaded / event.total); };
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300
      ? resolve() : reject(new Error(`Storage rejected the upload (${xhr.status}).`));
    xhr.onerror = () => reject(new Error("Upload couldn’t reach storage."));
    xhr.send(file);
  });
  return request<{ id: string }>(postId, "/confirm/" + encodeURIComponent(ticket), "POST");
}

export const listMaterials = (postId: string, page = 1) =>
  pb.collection("post_materials").getList<PostMaterial>(page, 20, {
    filter: pb.filter("content_item = {:id}", { id: postId }), sort: "-created,-id",
    fields: "id,kind,name,link_url,size,uploaded_by",
  });

export const addMaterialLink = (postId: string, name: string, url: string) =>
  request<{ id: string }>(postId, "/link", "POST", { name, url: safeMaterialUrl(url).href });

export const downloadMaterial = (postId: string, id: string) =>
  request<{ url: string }>(postId, "/download/" + encodeURIComponent(id), "GET");

export const deleteMaterial = (postId: string, id: string) =>
  request<{ ok: boolean }>(postId, "/" + encodeURIComponent(id), "DELETE");

