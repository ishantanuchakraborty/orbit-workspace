import { apiUrl, pb } from "./pb";

export const ACTIVE_CLIENT = 'archived_at = ""';
export const ACTIVE_CLIENT_REL = 'client.archived_at = ""';
export const ACTIVE_POST = `${ACTIVE_CLIENT} && ${ACTIVE_CLIENT_REL}`;
export const ARCHIVED_POST = '(archived_at != "" || client.archived_at != "")';

export async function setArchive(kind: "clients" | "posts", id: string, archived: boolean): Promise<{ archived_at: string }> {
  const res = await fetch(apiUrl(`/api/orbit/archive/${kind}/${encodeURIComponent(id)}`), {
    method: "POST",
    headers: { Authorization: pb.authStore.token, "Content-Type": "application/json" },
    body: JSON.stringify({ archived }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || "Could not change the archive status.");
  return data;
}
