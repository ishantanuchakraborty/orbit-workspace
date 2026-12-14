/**
 * Bringing existing writing into the knowledge base — Markdown and Word.
 *
 * Both parsers are loaded on demand: they're only needed the moment someone
 * picks a file, and `mammoth` in particular is far too heavy to sit in the
 * bundle everyone downloads.
 */

export interface ImportResult {
  title: string;
  html: string;
  warnings: string[];
}

/** Uploads an embedded picture and resolves to its served URL. */
export type ImageSink = (blob: Blob, filename: string) => Promise<string>;

/* --------------------------------------------------------------- sanitize */

// Mirrors what the editor's schema can actually hold. Anything else is dropped
// rather than carried into a doc that might later be published to the web.
const ALLOWED_TAGS = new Set([
  "h1", "h2", "h3", "h4", "p", "br", "hr",
  "strong", "b", "em", "i", "u", "s", "del", "mark", "code", "pre",
  "a", "img", "blockquote",
  "ul", "ol", "li",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td",
]);

const ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "title"]),
  img: new Set(["src", "alt", "title"]),
  th: new Set(["colspan", "rowspan"]),
  td: new Set(["colspan", "rowspan"]),
  ul: new Set(["data-type"]),
  li: new Set(["data-type", "data-checked"]),
};

const safeUrl = (raw: string, allowData: boolean) => {
  const url = raw.trim();
  if (/^(https?:|mailto:|\/|#)/i.test(url)) return url;
  if (allowData && /^data:image\//i.test(url)) return url;
  return null; // javascript:, vbscript:, everything else
};

/** Allowlist walk — unknown elements are unwrapped, keeping their text. */
export function sanitizeHtml(html: string): string {
  const holder = document.createElement("div");
  holder.innerHTML = html;

  const walk = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      const tag = child.tagName.toLowerCase();

      if (tag === "script" || tag === "style" || tag === "iframe" || tag === "object") {
        child.remove();
        continue;
      }

      // a picture we couldn't fetch or upload is worse than no picture
      if (tag === "img" && !safeUrl(child.getAttribute("src") ?? "", true)) {
        child.remove();
        continue;
      }

      if (!ALLOWED_TAGS.has(tag)) {
        walk(child);
        child.replaceWith(...Array.from(child.childNodes)); // keep the words
        continue;
      }

      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        if (!ALLOWED_ATTRS[tag]?.has(name)) {
          child.removeAttribute(attr.name);
          continue;
        }
        if (name === "href" || name === "src") {
          const url = safeUrl(attr.value, name === "src");
          if (url === null) child.removeAttribute(attr.name);
          else child.setAttribute(attr.name, url);
        }
      }

      walk(child);
    }
  };

  walk(holder);
  return holder.innerHTML;
}

/* -------------------------------------------------------------- checklists */

/**
 * GFM writes `- [x] item` as a plain `<li>` holding a checkbox input, which is
 * not how the editor stores checklists — and a bare input would be sanitized
 * away, silently turning a checklist into bullets. Reshape it into TipTap's
 * task list so imported SOP checklists survive with their ticks intact.
 */
function liftTaskLists(html: string): string {
  const holder = document.createElement("div");
  holder.innerHTML = html;

  for (const ul of Array.from(holder.querySelectorAll("ul"))) {
    const items = Array.from(ul.children).filter((li) => li.tagName === "LI");
    const boxes = items.map((li) => li.querySelector<HTMLInputElement>(':scope > input[type="checkbox"]'));
    if (!boxes.some(Boolean)) continue;

    ul.setAttribute("data-type", "taskList");
    items.forEach((li, i) => {
      const box = boxes[i];
      // the editor matches task items on data-type; data-checked alone leaves
      // the list empty and spills the real items out as plain bullets
      li.setAttribute("data-type", "taskItem");
      li.setAttribute("data-checked", box?.hasAttribute("checked") ? "true" : "false");
      box?.remove();
      if (!li.querySelector(":scope > p")) {
        const p = document.createElement("p");
        p.append(...Array.from(li.childNodes));
        li.append(p);
      }
    });
  }

  return holder.innerHTML;
}

/* ------------------------------------------------------------------ title */

/**
 * Uses a leading top-level heading as the document title and lifts it out of
 * the body, so an imported file doesn't show its own name twice.
 */
function splitTitle(html: string, fallback: string): { title: string; html: string } {
  const holder = document.createElement("div");
  holder.innerHTML = html;

  const first = holder.firstElementChild;
  if (first && first.tagName === "H1" && (first.textContent ?? "").trim()) {
    const title = first.textContent!.trim();
    first.remove();
    return { title, html: holder.innerHTML };
  }
  return { title: fallback, html };
}

const baseName = (filename: string) => filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();

/* ---------------------------------------------------------------- markdown */

async function fromMarkdown(file: File): Promise<ImportResult> {
  const { marked } = await import("marked");
  const text = await file.text();
  const raw = await marked.parse(text, { gfm: true, breaks: false });
  const clean = sanitizeHtml(liftTaskLists(raw));
  const { title, html } = splitTitle(clean, baseName(file.name));
  return { title, html, warnings: [] };
}

/* -------------------------------------------------------------------- docx */

async function fromDocx(file: File, sink?: ImageSink): Promise<ImportResult> {
  const mammoth = await import("mammoth");
  const warnings: string[] = [];
  let imageCount = 0;

  // Embedded pictures become real uploads. Left as base64 they'd routinely
  // blow past the content column on a single photo. An empty src marks one we
  // couldn't take; sanitizeHtml drops those elements.
  const convertImage = mammoth.images.imgElement(async (image) => {
    if (!sink) {
      warnings.push("Pictures were skipped.");
      return { src: "" };
    }
    try {
      const buffer = await image.readAsArrayBuffer();
      const type = image.contentType || "image/png";
      const ext = type.split("/")[1]?.split("+")[0] || "png";
      const url = await sink(new Blob([buffer], { type }), `import-${++imageCount}.${ext}`);
      return { src: url };
    } catch {
      warnings.push("A picture couldn't be uploaded and was skipped.");
      return { src: "" };
    }
  });

  const result = await mammoth.convertToHtml(
    { arrayBuffer: await file.arrayBuffer() },
    { convertImage },
  );

  if (result.messages.some((m: { type: string }) => m.type === "warning"))
    warnings.push("Some Word formatting has no equivalent here and was simplified.");

  const clean = sanitizeHtml(result.value);
  const { title, html } = splitTitle(clean, baseName(file.name));
  return { title, html, warnings };
}

/* ------------------------------------------------------------------ entry */

export const IMPORT_ACCEPT = ".md,.markdown,.txt,.docx";

export async function importDocFile(file: File, sink?: ImageSink): Promise<ImportResult> {
  const name = file.name.toLowerCase();

  if (name.endsWith(".docx")) return fromDocx(file, sink);
  if (/\.(md|markdown|txt)$/.test(name)) return fromMarkdown(file);

  if (name.endsWith(".doc"))
    throw new Error("Old .doc files aren't supported — open it in Word and save as .docx first.");
  throw new Error("Import a .md, .txt or .docx file.");
}
