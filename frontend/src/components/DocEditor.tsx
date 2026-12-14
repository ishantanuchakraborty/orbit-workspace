import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { Image } from "@tiptap/extension-image";
import { TextAlign } from "@tiptap/extension-text-align";
import { Highlight } from "@tiptap/extension-highlight";
import { TextStyleKit } from "@tiptap/extension-text-style";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { CharacterCount } from "@tiptap/extension-character-count";
import { SuperTable } from "./SuperTable";
import { IMPORT_ACCEPT } from "../lib/docImport";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  ChevronDown,
  Code2,
  FileUp,
  Highlighter,
  ImagePlus,
  Indent,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Outdent,
  Plus,
  Quote,
  Redo2,
  RemoveFormatting,
  Rows3,
  Sigma,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
} from "lucide-react";

interface Props {
  content: string;
  onChange: (html: string) => void;
  /** Uploads a picture and resolves to its served URL. */
  onUploadImage?: (file: File) => Promise<string>;
  /** Converts a Markdown/Word file to HTML for insertion at the cursor. */
  onImportFile?: (file: File) => Promise<string>;
}

/* ------------------------------------------------------------------ chrome */

function Btn({
  onClick,
  active,
  disabled,
  title,
  children,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // never steal the selection
      onClick={onClick}
      className={`rounded p-1.5 disabled:opacity-30 ${
        active ? "bg-brand-100 text-brand-700" : "text-neutral-600 hover:bg-neutral-200/70"
      }`}
    >
      {children}
    </button>
  );
}

const Sep = () => <div className="mx-1 h-5 w-px shrink-0 bg-neutral-300" />;

/** Click-outside popover used by the colour pickers and the Insert menu. */
function Popover({
  label,
  title,
  children,
  wide,
}: {
  label: React.ReactNode;
  title: string;
  children: (close: () => void) => React.ReactNode;
  wide?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        title={title}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-0.5 rounded p-1.5 ${
          open ? "bg-brand-100 text-brand-700" : "text-neutral-600 hover:bg-neutral-200/70"
        }`}
      >
        {label}
        <ChevronDown className="size-3" />
      </button>
      {open && (
        <div
          className={`absolute left-0 top-full z-30 mt-1 rounded-lg border border-neutral-200 bg-surface p-2 shadow-xl ${
            wide ? "w-52" : ""
          }`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ palettes etc */

const TEXT_COLORS = [
  ["#171717", "Black"], ["#525252", "Grey"], ["#b43d18", "Orbit coral"], ["#f16334", "Coral light"],
  ["#b91c1c", "Red"], ["#c2410c", "Orange"], ["#a16207", "Amber"], ["#15803d", "Green"],
  ["#0f766e", "Teal"], ["#1d4ed8", "Blue"], ["#6d28d9", "Violet"], ["#be185d", "Pink"],
] as const;

const HIGHLIGHTS = [
  ["#fef08a", "Yellow"], ["#bbf7d0", "Green"], ["#bfdbfe", "Blue"],
  ["#fbcfe8", "Pink"], ["#fde7dc", "Coral"], ["#e5e5e5", "Grey"],
] as const;

const BLOCKS = [
  { label: "Normal text", cls: "text-sm", is: (e: Editor) => e.isActive("paragraph") && !e.isActive("heading"), run: (e: Editor) => e.chain().focus().setParagraph().run() },
  { label: "Title", cls: "font-display text-xl font-semibold", is: (e: Editor) => e.isActive("heading", { level: 1 }), run: (e: Editor) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { label: "Heading", cls: "font-display text-lg font-semibold", is: (e: Editor) => e.isActive("heading", { level: 2 }), run: (e: Editor) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { label: "Subheading", cls: "font-display text-base font-semibold", is: (e: Editor) => e.isActive("heading", { level: 3 }), run: (e: Editor) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { label: "Small heading", cls: "text-sm font-semibold", is: (e: Editor) => e.isActive("heading", { level: 4 }), run: (e: Editor) => e.chain().focus().toggleHeading({ level: 4 }).run() },
];

/* ----------------------------------------------------------------- editor */

export default function DocEditor({ content, onChange, onUploadImage, onImportFile }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState("");

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false }, heading: { levels: [1, 2, 3, 4] } }),
      TextStyleKit, // colour, font size, background colour
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TaskList,
      TaskItem.configure({ nested: true }),
      SuperTable, // before TableKit — it claims table[data-supertable] first
      TableKit.configure({ table: { resizable: true } }),
      Image.configure({ inline: false, allowBase64: false }),
      CharacterCount,
    ],
    content,
    editorProps: {
      attributes: { class: "doc-page doc-body focus:outline-none" },
      handleDrop: (_view, event) => {
        const file = event.dataTransfer?.files?.[0];
        if (!file?.type.startsWith("image/") || !onUploadImage) return false;
        event.preventDefault();
        insertImage(file);
        return true;
      },
      handlePaste: (_view, event) => {
        const file = Array.from(event.clipboardData?.files ?? [])[0];
        if (!file?.type.startsWith("image/") || !onUploadImage) return false;
        event.preventDefault();
        insertImage(file);
        return true;
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  });

  async function insertImage(file: File) {
    if (!editor || !onUploadImage) return;
    setUploading(true);
    try {
      const url = await onUploadImage(file);
      editor.chain().focus().setImage({ src: url, alt: file.name }).run();
    } finally {
      setUploading(false);
    }
  }

  async function insertFile(file: File) {
    if (!editor || !onImportFile) return;
    setBusy(`Importing ${file.name}…`);
    try {
      const html = await onImportFile(file);
      editor.chain().focus().insertContent(html).run();
    } catch (err) {
      setBusy(err instanceof Error ? err.message : "Import failed.");
      window.setTimeout(() => setBusy(""), 5000);
      return;
    }
    setBusy("");
  }

  if (!editor) return null;

  const setLink = () => {
    const prev = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("Link URL", prev ?? "https://");
    if (url === null) return;
    if (url === "") editor.chain().focus().unsetLink().run();
    else editor.chain().focus().setLink({ href: url }).run();
  };

  const inTable = editor.isActive("table");
  const activeBlock = BLOCKS.find((b) => b.is(editor)) ?? BLOCKS[0];
  const words = editor.storage.characterCount.words();

  return (
    <div className="doc-editor">
      {/* ---------------------------------------------------------- toolbar */}
      <div className="no-print sticky top-12 z-20 -mx-4 border-b border-neutral-200 bg-neutral-50/95 px-4 py-1.5 backdrop-blur lg:-mx-6 lg:px-6">
        <div className="flex flex-wrap items-center gap-0.5">
          <Btn title="Undo" onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()}>
            <Undo2 className="size-4" />
          </Btn>
          <Btn title="Redo" onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()}>
            <Redo2 className="size-4" />
          </Btn>
          <Sep />

          {/* paragraph style */}
          <Popover title="Paragraph style" wide label={<span className="w-24 truncate text-left text-sm">{activeBlock.label}</span>}>
            {(close) => (
              <div className="space-y-0.5">
                {BLOCKS.map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { b.run(editor); close(); }}
                    className={`block w-full rounded px-2 py-1.5 text-left hover:bg-neutral-100 ${b.cls} ${
                      b.is(editor) ? "text-brand-700" : ""
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            )}
          </Popover>
          <Sep />

          <Btn title="Bold  (Ctrl+B)" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
            <Bold className="size-4" />
          </Btn>
          <Btn title="Italic  (Ctrl+I)" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
            <Italic className="size-4" />
          </Btn>
          <Btn title="Underline  (Ctrl+U)" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}>
            <UnderlineIcon className="size-4" />
          </Btn>
          <Btn title="Strikethrough" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}>
            <Strikethrough className="size-4" />
          </Btn>

          <Popover title="Text colour" label={<Baseline className="size-4" />}>
            {(close) => (
              <>
                <div className="grid grid-cols-6 gap-1">
                  {TEXT_COLORS.map(([hex, name]) => (
                    <button
                      key={hex}
                      type="button"
                      title={name}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => { editor.chain().focus().setColor(hex).run(); close(); }}
                      className="size-6 rounded border border-neutral-200"
                      style={{ background: hex }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { editor.chain().focus().unsetColor().run(); close(); }}
                  className="mt-2 w-full rounded px-2 py-1 text-xs text-neutral-500 hover:bg-neutral-100"
                >
                  Default colour
                </button>
              </>
            )}
          </Popover>

          <Popover title="Highlight" label={<Highlighter className="size-4" />}>
            {(close) => (
              <>
                <div className="grid grid-cols-6 gap-1">
                  {HIGHLIGHTS.map(([hex, name]) => (
                    <button
                      key={hex}
                      type="button"
                      title={name}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => { editor.chain().focus().setHighlight({ color: hex }).run(); close(); }}
                      className="size-6 rounded border border-neutral-200"
                      style={{ background: hex }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { editor.chain().focus().unsetHighlight().run(); close(); }}
                  className="mt-2 w-full rounded px-2 py-1 text-xs text-neutral-500 hover:bg-neutral-100"
                >
                  No highlight
                </button>
              </>
            )}
          </Popover>
          <Sep />

          <Btn title="Align left" active={editor.isActive({ textAlign: "left" })} onClick={() => editor.chain().focus().setTextAlign("left").run()}>
            <AlignLeft className="size-4" />
          </Btn>
          <Btn title="Align centre" active={editor.isActive({ textAlign: "center" })} onClick={() => editor.chain().focus().setTextAlign("center").run()}>
            <AlignCenter className="size-4" />
          </Btn>
          <Btn title="Align right" active={editor.isActive({ textAlign: "right" })} onClick={() => editor.chain().focus().setTextAlign("right").run()}>
            <AlignRight className="size-4" />
          </Btn>
          <Btn title="Justify" active={editor.isActive({ textAlign: "justify" })} onClick={() => editor.chain().focus().setTextAlign("justify").run()}>
            <AlignJustify className="size-4" />
          </Btn>
          <Sep />

          <Btn title="Bulleted list" active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
            <List className="size-4" />
          </Btn>
          <Btn title="Numbered list" active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
            <ListOrdered className="size-4" />
          </Btn>
          <Btn title="Checklist" active={editor.isActive("taskList")} onClick={() => editor.chain().focus().toggleTaskList().run()}>
            <ListChecks className="size-4" />
          </Btn>
          <Btn title="Indent" onClick={() => editor.chain().focus().sinkListItem("listItem").run()} disabled={!editor.can().sinkListItem("listItem")}>
            <Indent className="size-4" />
          </Btn>
          <Btn title="Outdent" onClick={() => editor.chain().focus().liftListItem("listItem").run()} disabled={!editor.can().liftListItem("listItem")}>
            <Outdent className="size-4" />
          </Btn>
          <Sep />

          <Btn title="Link" active={editor.isActive("link")} onClick={setLink}>
            <Link2 className="size-4" />
          </Btn>

          {/* insert menu */}
          <Popover title="Insert" wide label={<span className="flex items-center gap-1 text-sm"><Plus className="size-4" /> Insert</span>}>
            {(close) => {
              const item = (icon: React.ReactNode, label: string, run: () => void, hint?: string) => (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { run(); close(); }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-neutral-100"
                >
                  {icon}
                  <span className="flex-1">{label}</span>
                  {hint && <span className="text-[10px] text-neutral-400">{hint}</span>}
                </button>
              );
              return (
                <div className="space-y-0.5">
                  {item(<TableIcon className="size-4 text-neutral-500" />, "Table", () =>
                    editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), "3×3")}
                  {item(<Sigma className="size-4 text-neutral-500" />, "Super table", () =>
                    editor.chain().focus().insertSuperTable().run(), "sum, avg…")}
                  {onUploadImage &&
                    item(<ImagePlus className="size-4 text-neutral-500" />, "Image", () => fileInput.current?.click())}
                  {onImportFile &&
                    item(<FileUp className="size-4 text-neutral-500" />, "Import a file", () =>
                      importInput.current?.click(), ".md, .docx")}
                  {item(<Quote className="size-4 text-neutral-500" />, "Quote", () => editor.chain().focus().toggleBlockquote().run())}
                  {item(<Code2 className="size-4 text-neutral-500" />, "Code block", () => editor.chain().focus().toggleCodeBlock().run())}
                  {item(<Minus className="size-4 text-neutral-500" />, "Divider", () => editor.chain().focus().setHorizontalRule().run())}
                </div>
              );
            }}
          </Popover>

          <Btn title="Clear formatting" onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}>
            <RemoveFormatting className="size-4" />
          </Btn>

          <span className="ml-auto pl-2 text-xs text-neutral-400">
            {busy || (uploading ? "Uploading image…" : `${words} word${words === 1 ? "" : "s"}`)}
          </span>
        </div>

        {/* table controls only exist while the cursor is inside a table */}
        {inTable && (
          <div className="mt-1 flex flex-wrap items-center gap-0.5 border-t border-neutral-200 pt-1">
            <span className="mr-1 flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-neutral-400">
              <Rows3 className="size-3.5" /> Table
            </span>
            <Btn title="Insert row above" onClick={() => editor.chain().focus().addRowBefore().run()}>
              <span className="px-1 text-xs">Row ↑</span>
            </Btn>
            <Btn title="Insert row below" onClick={() => editor.chain().focus().addRowAfter().run()}>
              <span className="px-1 text-xs">Row ↓</span>
            </Btn>
            <Btn title="Insert column left" onClick={() => editor.chain().focus().addColumnBefore().run()}>
              <span className="px-1 text-xs">Col ←</span>
            </Btn>
            <Btn title="Insert column right" onClick={() => editor.chain().focus().addColumnAfter().run()}>
              <span className="px-1 text-xs">Col →</span>
            </Btn>
            <Sep />
            <Btn title="Delete row" onClick={() => editor.chain().focus().deleteRow().run()}>
              <span className="px-1 text-xs">Delete row</span>
            </Btn>
            <Btn title="Delete column" onClick={() => editor.chain().focus().deleteColumn().run()}>
              <span className="px-1 text-xs">Delete column</span>
            </Btn>
            <Sep />
            <Btn title="Toggle header row" onClick={() => editor.chain().focus().toggleHeaderRow().run()}>
              <span className="px-1 text-xs">Header row</span>
            </Btn>
            <Btn title="Merge or split cells" onClick={() => editor.chain().focus().mergeOrSplit().run()}>
              <span className="px-1 text-xs">Merge / split</span>
            </Btn>
            <Btn title="Delete table" onClick={() => editor.chain().focus().deleteTable().run()}>
              <Trash2 className="size-4 text-danger" />
            </Btn>
          </div>
        )}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) insertImage(f);
          e.target.value = ""; // same file twice in a row should still fire
        }}
      />
      <input
        ref={importInput}
        type="file"
        accept={IMPORT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) insertFile(f);
          e.target.value = "";
        }}
      />

      {/* ------------------------------------------------------------- page */}
      <div className="doc-canvas">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
