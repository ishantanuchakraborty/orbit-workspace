import { ClientResponseError } from "pocketbase";

// Flattens a PocketBase validation error into "field: message" lines.
export function pbErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ClientResponseError) {
    const fieldErrors = Object.entries(err.response?.data ?? {})
      .map(([field, detail]) => {
        const msg = (detail as { message?: string })?.message ?? "is invalid.";
        return `${field.replace(/_/g, " ")}: ${msg}`;
      })
      .join(" ");
    return fieldErrors || err.response?.message || fallback;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}
