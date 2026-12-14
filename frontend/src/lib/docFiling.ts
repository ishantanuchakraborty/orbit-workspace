import { pb } from "./pb";
import type { ClientRecord, DocFolderRecord } from "./types";

export const WORKSPACE_DOCS = "__workspace";
export const UNFILED_DOCS = "__unfiled";
export const DOC_EXPAND = "owner,client,shared_with,folder";
export type FilingClient = Pick<ClientRecord, "id" | "brand_name" | "archived_at">;

export function filingClients() {
  return pb.collection("clients").getFullList<FilingClient>({ sort: "brand_name", fields: "id,brand_name,archived_at" });
}
export function filingFolders() {
  return pb.collection("doc_folders").getFullList<DocFolderRecord>({ sort: "name", fields: "id,name,client" });
}

export function filingPath(client: string, folder = "") {
  const params = new URLSearchParams({ client: client || WORKSPACE_DOCS });
  if (folder) params.set("folder", folder);
  return "/docs?" + params.toString();
}
