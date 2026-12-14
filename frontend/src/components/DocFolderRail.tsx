import { useMemo } from "react";
import { ChevronRight, Folder, Inbox, Library } from "lucide-react";
import type { DocRecord } from "../lib/types";

interface Props {
  docs: DocRecord[];
  selected: string; // "" = all, "__untagged" = docs with no tag, else a tag
  onSelect: (tag: string) => void;
}

export const UNTAGGED = "__untagged";

/** Docs carrying this tag, including anything filed deeper under it. */
export const matchesTag = (doc: DocRecord, tag: string) => {
  if (!tag) return true;
  if (tag === UNTAGGED) return (doc.tags?.length ?? 0) === 0;
  return (doc.tags ?? []).some((t) => t === tag || t.startsWith(`${tag}/`));
};

interface Node {
  path: string; // full tag, e.g. "Clients/Northwind Solar"
  name: string; // last segment
  depth: number;
  count: number;
}

/**
 * Turns the flat tag list into a folder tree.
 *
 * A tag is a path: "Clients/Northwind Solar" files itself under "Clients", and the
 * parent is implied — nobody has to create it first. Counts include everything
 * nested underneath, which is what you'd expect a folder to say.
 */
function buildTree(docs: DocRecord[]): Node[] {
  const paths = new Set<string>();
  for (const d of docs)
    for (const tag of d.tags ?? []) {
      const parts = tag.split("/").map((p) => p.trim()).filter(Boolean);
      // register every ancestor so intermediate folders exist even if unused
      for (let i = 1; i <= parts.length; i++) paths.add(parts.slice(0, i).join("/"));
    }

  return [...paths]
    .sort((a, b) => a.localeCompare(b))
    .map((path) => ({
      path,
      name: path.split("/").pop()!,
      depth: path.split("/").length - 1,
      count: docs.filter((d) => matchesTag(d, path)).length,
    }));
}

export default function DocFolderRail({ docs, selected, onSelect }: Props) {
  const tree = useMemo(() => buildTree(docs), [docs]);
  const untagged = useMemo(() => docs.filter((d) => (d.tags?.length ?? 0) === 0).length, [docs]);

  const row = (key: string, label: string, count: number, icon: React.ReactNode, depth = 0) => (
    <button
      key={key}
      onClick={() => onSelect(key)}
      style={{ paddingLeft: `${8 + depth * 14}px` }}
      className={`flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-sm ${
        selected === key ? "bg-brand-50 font-medium text-brand-800" : "text-neutral-600 hover:bg-neutral-100"
      }`}
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      <span className="shrink-0 text-xs text-neutral-400">{count}</span>
    </button>
  );

  return (
    <nav className="space-y-0.5">
      {row("", "All docs", docs.length, <Library className="size-4 shrink-0 text-neutral-400" />)}
      {tree.map((n) =>
        row(
          n.path,
          n.name,
          n.count,
          n.depth === 0 ? (
            <Folder className="size-4 shrink-0 text-neutral-400" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-neutral-300" />
          ),
          n.depth,
        ),
      )}
      {untagged > 0 && row(UNTAGGED, "Unfiled", untagged, <Inbox className="size-4 shrink-0 text-neutral-400" />)}
    </nav>
  );
}
