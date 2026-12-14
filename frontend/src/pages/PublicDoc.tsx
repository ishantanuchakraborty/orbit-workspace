import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Download, Printer } from "lucide-react";
import { format } from "date-fns";
import { pb } from "../lib/pb";
import { useWorkspaceBrand } from "../lib/branding";
import { DocPrintFooter, DocPrintHeader } from "../components/DocPrintChrome";
import { docToMarkdown, downloadText, slugify } from "../lib/docExport";
import type { DocRecord } from "../lib/types";

/**
 * Public doc page — /d/:id, no login. Only resolves for docs whose visibility
 * is "public"; the API rule enforces that, so an unpublished id just 404s.
 */
export default function PublicDoc() {
  const brand = useWorkspaceBrand();
  const { docId } = useParams<{ docId: string }>();
  const [doc, setDoc] = useState<DocRecord | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!docId) return;
    pb.collection("docs")
      .getOne<DocRecord>(docId, { expand: "client" })
      .then(setDoc)
      .catch(() => setMissing(true));
  }, [docId]);

  return (
    <div className="min-h-screen bg-neutral-200/60 p-4 sm:py-10">
      <div className="mx-auto max-w-[860px]">
        <div className="no-print mb-5 flex items-center justify-between">
          <img src={brand.logoPath} alt={brand.workspaceName} className="h-8 max-w-36 object-contain" />
          {doc && (
            <div className="flex gap-2">
              <button
                onClick={() => downloadText(`${slugify(doc.title)}.md`, docToMarkdown(doc))}
                className="flex items-center gap-1.5 rounded-md border border-neutral-300 bg-surface px-3 py-1.5 text-sm font-medium hover:bg-neutral-50"
              >
                <Download className="size-4" /> .md
              </button>
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 rounded-md border border-neutral-300 bg-surface px-3 py-1.5 text-sm font-medium hover:bg-neutral-50"
              >
                <Printer className="size-4" /> PDF
              </button>
            </div>
          )}
        </div>

        {missing ? (
          <div className="rounded-xl border border-neutral-200 bg-surface p-10 text-center text-sm text-neutral-500">
            This document isn't available.
          </div>
        ) : !doc ? (
          <div className="rounded-xl border border-neutral-200 bg-surface p-10 text-center text-sm text-neutral-400">
            Loading…
          </div>
        ) : (
          <article className="doc-page print-area">
            <DocPrintHeader
              title={doc.title}
              summary={doc.summary}
              category={doc.category}
              client={doc.expand?.client?.brand_name}
              updated={doc.updated}
            />
            <header className="no-print mb-6 border-b border-neutral-200 pb-5">
              <h1 className="font-display text-3xl font-semibold">{doc.title}</h1>
              {doc.summary && <p className="mt-2 text-neutral-500">{doc.summary}</p>}
              <p className="mt-3 text-xs text-neutral-400">
                {doc.expand?.client?.brand_name ? `${doc.expand.client.brand_name} · ` : ""}
                Updated {format(new Date(doc.updated), "d MMMM yyyy")}
              </p>
            </header>
            <div className="doc-body" dangerouslySetInnerHTML={{ __html: doc.content }} />
            <DocPrintFooter title={doc.title} published />
            <footer className="no-print mt-10 border-t border-neutral-200 pt-4 text-center text-xs text-neutral-400">
              {brand.workspaceName} · Published with Orbit
            </footer>
          </article>
        )}
      </div>
    </div>
  );
}
