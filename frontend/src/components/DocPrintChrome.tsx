import { format } from "date-fns";
import { useWorkspaceBrand } from "../lib/branding";
import { DOC_CATEGORY_LABELS, type DocCategory } from "../lib/types";

interface Props {
  title: string;
  summary?: string;
  category: DocCategory;
  client?: string;
  author?: string;
  updated: string;
  published?: boolean;
}

/**
 * Workspace print letterhead. These blocks are `display:none` on screen and only
 * appear in the PDF, so the reading view stays clean while the exported
 * document comes out on company stationery.
 *
 * They take plain values rather than the record so they can render the *draft*
 * while you're still editing — printing mid-edit has to put your current title
 * on the page, not the last saved one.
 *
 * Header and footer are separate components because they bracket the body: the
 * footer has to sit after the content in document order or it prints at the top.
 */
export function DocPrintHeader({ title, summary, category, client, author, updated }: Props) {
  const { workspaceName, logoPath, letterhead } = useWorkspaceBrand();
  const meta = [
    DOC_CATEGORY_LABELS[category],
    client,
    author,
    `Updated ${format(new Date(updated), "d MMMM yyyy")}`,
  ].filter(Boolean);

  return (
    <>
      {/* the coral masthead: a small block left, a long round-shouldered bar right */}
      <div className="print-only lh-band" aria-hidden="true">
        <span className="lh-band-block" />
        <span className="lh-band-sweep" />
      </div>

      <div className="print-only doc-letterhead">
        <div className="lh-identity">
          <img src={letterhead.logoPath || logoPath} alt="" />
          <div>
            <div className="lh-name">{letterhead.legalName || workspaceName}</div>
            {letterhead.registration && <div className="lh-llpin">{letterhead.registration}</div>}
          </div>
        </div>

        {(letterhead.taxLabel || letterhead.address) && (
          <div className="lh-registry">
            {letterhead.taxLabel && <p>{letterhead.taxLabel}</p>}
            {letterhead.address && <p><strong>Address:</strong> {letterhead.address}</p>}
          </div>
        )}
      </div>

      <div className="print-only doc-titleblock">
        <h1>{title || "Untitled document"}</h1>
        {summary && <div className="tb-summary">{summary}</div>}
        <div className="tb-meta">{meta.join("  ·  ")}</div>
      </div>
    </>
  );
}

export function DocPrintFooter({ title, published }: Pick<Props, "title" | "published">) {
  const { letterhead } = useWorkspaceBrand();
  const contacts = [letterhead.phone, letterhead.email, letterhead.website].filter(Boolean);
  return (
    <div className="print-only doc-printfoot">
      {contacts.length > 0 && <div className="pf-contact">{contacts.map((contact, index) => <span key={index}>{contact}</span>)}</div>}
      <div className="pf-note">
        <span>{title}</span>
        <span>
          {published ? "Published document" : "Internal document — not for external circulation"}
        </span>
      </div>
    </div>
  );
}
