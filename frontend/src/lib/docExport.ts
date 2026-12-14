import type { DocRecord } from "./types";

/**
 * TipTap HTML → Markdown. The editor only ever emits a small, known set of
 * tags (headings, paragraphs, lists, bold/italic, links, blockquote, code),
 * so a focused converter beats pulling in a general-purpose library.
 */
function nodeToMd(node: Node, listDepth = 0): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? "").replace(/\s+/g, " ");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";

  const el = node as HTMLElement;
  const kids = (depth = listDepth) =>
    Array.from(el.childNodes)
      .map((c) => nodeToMd(c, depth))
      .join("");

  switch (el.tagName.toLowerCase()) {
    case "h1":
      return `\n# ${kids().trim()}\n\n`;
    case "h2":
      return `\n## ${kids().trim()}\n\n`;
    case "h3":
      return `\n### ${kids().trim()}\n\n`;
    case "h4":
      return `\n#### ${kids().trim()}\n\n`;
    case "p": {
      const t = kids().trim();
      return t ? `${t}\n\n` : "";
    }
    case "strong":
    case "b":
      return `**${kids().trim()}**`;
    case "em":
    case "i":
      return `*${kids().trim()}*`;
    case "s":
    case "del":
      return `~~${kids().trim()}~~`;
    case "code":
      return `\`${kids().trim()}\``;
    case "pre":
      return `\n\`\`\`\n${el.textContent ?? ""}\n\`\`\`\n\n`;
    case "a":
      return `[${kids().trim()}](${el.getAttribute("href") ?? ""})`;
    case "blockquote":
      return (
        kids()
          .trim()
          .split("\n")
          .map((l) => `> ${l}`)
          .join("\n") + "\n\n"
      );
    case "ul":
    case "ol": {
      const ordered = el.tagName.toLowerCase() === "ol";
      const task = el.getAttribute("data-type") === "taskList";
      const indent = "  ".repeat(listDepth);
      const items = Array.from(el.children)
        .filter((c) => c.tagName.toLowerCase() === "li")
        .map((li, i) => {
          // checklists survive the round trip as GitHub-style task items
          const bullet = task
            ? `- [${li.getAttribute("data-checked") === "true" ? "x" : " "}]`
            : ordered
              ? `${i + 1}.`
              : "-";
          const inner = Array.from(li.childNodes)
            .filter((c) => !(c.nodeType === Node.ELEMENT_NODE && (c as HTMLElement).tagName === "LABEL"))
            .map((c) => nodeToMd(c, listDepth + 1))
            .join("")
            .trim();
          // nested lists already carry their own newlines
          return `${indent}${bullet} ${inner.replace(/\n{2,}/g, "\n")}`;
        })
        .join("\n");
      return `${items}\n\n`;
    }
    case "table": {
      const rows = Array.from(el.querySelectorAll("tr")).map((tr) =>
        Array.from(tr.children).map((cell) =>
          Array.from(cell.childNodes)
            .map((c) => nodeToMd(c))
            .join("")
            .replace(/\n+/g, " ")
            .replace(/\|/g, "\\|")
            .trim(),
        ),
      );
      if (rows.length === 0) return "";
      // markdown tables need a header row, so promote the first row if the
      // author turned the header off
      const width = Math.max(...rows.map((r) => r.length));
      const pad = (r: string[]) => [...r, ...Array(width - r.length).fill("")];
      const line = (r: string[]) => `| ${pad(r).join(" | ")} |`;
      const [head, ...body] = rows;
      return [line(head), `| ${Array(width).fill("---").join(" | ")} |`, ...body.map(line)].join("\n") + "\n\n";
    }
    case "img": {
      const src = el.getAttribute("src") ?? "";
      return src ? `\n![${el.getAttribute("alt") ?? ""}](${src})\n\n` : "";
    }
    case "mark":
      return `==${kids().trim()}==`;
    case "br":
      return "\n";
    case "hr":
      return "\n---\n\n";
    default:
      return kids();
  }
}

export function htmlToMarkdown(html: string): string {
  const holder = document.createElement("div");
  holder.innerHTML = html || "";
  return nodeToMd(holder)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Full .md file: front-matter-ish header, then the body. */
export function docToMarkdown(doc: DocRecord, ownerName?: string): string {
  const lines = [`# ${doc.title}`, ""];
  if (doc.summary) lines.push(`_${doc.summary}_`, "");
  const meta: string[] = [];
  if (ownerName) meta.push(`Author: ${ownerName}`);
  if (doc.expand?.client?.brand_name) meta.push(`Client: ${doc.expand.client.brand_name}`);
  meta.push(`Updated: ${new Date(doc.updated).toLocaleDateString()}`);
  lines.push(meta.join(" · "), "", "---", "", htmlToMarkdown(doc.content), "");
  return lines.join("\n");
}

export function downloadText(filename: string, text: string, mime = "text/markdown") {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Safe-ish filename from a title. */
export const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "document";
