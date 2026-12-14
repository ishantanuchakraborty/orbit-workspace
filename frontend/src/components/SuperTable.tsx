import { Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Plus, X } from "lucide-react";

/* ============================================================== the model */

export type SuperCalc = "none" | "count" | "filled" | "empty" | "sum" | "avg" | "min" | "max";

export interface SuperColumn {
  name: string;
  calc: SuperCalc;
}

const CALC_LABELS: Record<SuperCalc, string> = {
  none: "Calculate",
  count: "Count all",
  filled: "Filled",
  empty: "Empty",
  sum: "Sum",
  avg: "Average",
  min: "Min",
  max: "Max",
};

/** Cells are typed as text; a value counts as a number if it parses like one. */
function toNumber(v: string): number | null {
  const cleaned = (v ?? "").replace(/[,\s₹$€£%]/g, "");
  if (cleaned === "" || !/^-?\d*\.?\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const fmt = (n: number) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n);

/** The one bit of real logic here: a column's result from its cells. */
export function calcValue(values: string[], calc: SuperCalc): string {
  if (calc === "none") return "";
  const filled = values.filter((v) => (v ?? "").trim() !== "");
  if (calc === "count") return String(values.length);
  if (calc === "filled") return String(filled.length);
  if (calc === "empty") return String(values.length - filled.length);

  const nums = filled.map(toNumber).filter((n): n is number => n !== null);
  if (nums.length === 0) return "—"; // nothing numeric to add up
  const total = nums.reduce((a, b) => a + b, 0);
  switch (calc) {
    case "sum": return fmt(total);
    case "avg": return fmt(total / nums.length);
    case "min": return fmt(Math.min(...nums));
    case "max": return fmt(Math.max(...nums));
    default: return "";
  }
}

/** "Sum 1,240" — what lands in the footer cell and in the exported HTML. */
export const calcText = (values: string[], calc: SuperCalc) =>
  calc === "none" ? "" : `${CALC_LABELS[calc]} ${calcValue(values, calc)}`;

/* ================================================================ node view */

function SuperTableView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const columns = node.attrs.columns as SuperColumn[];
  const rows = node.attrs.rows as string[][];
  const editable = editor.isEditable;

  /**
   * Every mutation reads the node back out of the *current* editor state
   * rather than closing over the render-time `node.attrs`. Two edits landing
   * in the same frame — which is just ordinary fast typing — would otherwise
   * each compute their result from the same stale snapshot and the second
   * would silently discard the first.
   */
  const patch = (build: (a: { columns: SuperColumn[]; rows: string[][] }) => Record<string, unknown>) => {
    const pos = typeof getPos === "function" ? getPos() : null;
    const live = pos === null || pos === undefined ? null : editor.state.doc.nodeAt(pos);
    const attrs = live?.type.name === node.type.name ? live.attrs : node.attrs;
    updateAttributes(build({ columns: attrs.columns, rows: attrs.rows }));
  };

  const setCell = (r: number, c: number, value: string) =>
    patch(({ rows }) => ({
      rows: rows.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? value : cell)) : row)),
    }));

  const setColumn = (c: number, next: Partial<SuperColumn>) =>
    patch(({ columns }) => ({ columns: columns.map((col, i) => (i === c ? { ...col, ...next } : col)) }));

  const addRow = () => patch(({ columns, rows }) => ({ rows: [...rows, columns.map(() => "")] }));

  const addColumn = () =>
    patch(({ columns, rows }) => ({
      columns: [...columns, { name: `Column ${columns.length + 1}`, calc: "none" as SuperCalc }],
      rows: rows.map((r) => [...r, ""]),
    }));

  const removeRow = (r: number) => patch(({ rows }) => ({ rows: rows.filter((_, i) => i !== r) }));

  const removeColumn = (c: number) =>
    patch(({ columns, rows }) => ({
      columns: columns.filter((_, i) => i !== c),
      rows: rows.map((r) => r.filter((_, i) => i !== c)),
    }));

  const cellCls =
    "w-full min-w-0 bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-neutral-300 focus:bg-brand-50/60";

  return (
    <NodeViewWrapper className="super-table-wrap" contentEditable={false}>
      <div className="overflow-x-auto">
        <table className="super-table">
          <thead>
            <tr>
              {columns.map((col, c) => (
                <th key={c}>
                  <div className="flex items-center gap-1">
                    {editable ? (
                      <input
                        value={col.name}
                        onChange={(e) => setColumn(c, { name: e.target.value })}
                        placeholder="Column"
                        className={`${cellCls} font-semibold`}
                      />
                    ) : (
                      <span className="px-2.5 py-1.5 font-semibold">{col.name}</span>
                    )}
                    {editable && columns.length > 1 && (
                      <button
                        type="button"
                        title="Delete column"
                        onClick={() => removeColumn(c)}
                        className="st-kill shrink-0 rounded p-0.5 text-neutral-300 hover:bg-red-50 hover:text-danger"
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}>
                    <div className="flex items-center">
                      {editable ? (
                        <input
                          value={cell}
                          onChange={(e) => setCell(r, c, e.target.value)}
                          className={cellCls}
                        />
                      ) : (
                        <span className="px-2.5 py-1.5">{cell}</span>
                      )}
                      {editable && c === row.length - 1 && rows.length > 1 && (
                        <button
                          type="button"
                          title="Delete row"
                          onClick={() => removeRow(r)}
                          className="st-kill shrink-0 rounded p-0.5 text-neutral-300 hover:bg-red-50 hover:text-danger"
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>

          <tfoot>
            <tr>
              {columns.map((col, c) => {
                const cells = rows.map((r) => r[c] ?? "");
                return (
                  <td key={c}>
                    {editable ? (
                      <select
                        value={col.calc}
                        onChange={(e) => setColumn(c, { calc: e.target.value as SuperCalc })}
                        title="Column calculation"
                        className={`w-full cursor-pointer bg-transparent px-2 py-1 text-xs outline-none ${
                          col.calc === "none" ? "text-neutral-300" : "font-semibold text-brand-800"
                        }`}
                      >
                        {/* each option previews its own result, Notion-style */}
                        {(Object.keys(CALC_LABELS) as SuperCalc[]).map((k) => (
                          <option key={k} value={k}>
                            {k === "none" ? "Calculate" : `${CALC_LABELS[k]} · ${calcValue(cells, k)}`}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="px-2 py-1 text-xs font-semibold text-brand-800">
                        {calcText(cells, col.calc)}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>

      {editable && (
        <div className="st-actions mt-1 flex gap-1.5">
          <button
            type="button"
            onClick={addRow}
            className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-neutral-500 hover:bg-neutral-100"
          >
            <Plus className="size-3" /> Row
          </button>
          <button
            type="button"
            onClick={addColumn}
            className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-neutral-500 hover:bg-neutral-100"
          >
            <Plus className="size-3" /> Column
          </button>
        </div>
      )}
    </NodeViewWrapper>
  );
}

/* ================================================================ the node */

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    superTable: {
      insertSuperTable: () => ReturnType;
    };
  }
}

/**
 * A small Notion-style database table: typed cells plus a per-column summary
 * row (sum, average, count, min, max).
 *
 * It's an atom — ProseMirror doesn't manage the cells, the node view does —
 * but `renderHTML` still emits a plain `<table>` carrying its model in a data
 * attribute. That matters: the reading view, the PDF and the Markdown export
 * all see an ordinary table and need to know nothing about this extension,
 * while the editor round-trips the model losslessly.
 */
export const SuperTable = Node.create({
  name: "superTable",
  group: "block",
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      columns: {
        default: [
          { name: "Item", calc: "none" },
          { name: "Owner", calc: "none" },
          { name: "Amount", calc: "sum" },
        ] as SuperColumn[],
      },
      rows: { default: [["", "", ""], ["", "", ""], ["", "", ""]] as string[][] },
    };
  },

  parseHTML() {
    return [
      {
        tag: "table[data-supertable]",
        getAttrs: (el) => {
          try {
            const model = JSON.parse((el as HTMLElement).getAttribute("data-supertable") || "");
            if (!Array.isArray(model?.columns) || !Array.isArray(model?.rows)) return false;
            return { columns: model.columns, rows: model.rows };
          } catch {
            return false; // malformed → let the normal table extension have it
          }
        },
      },
    ];
  },

  renderHTML({ node }) {
    const columns = node.attrs.columns as SuperColumn[];
    const rows = node.attrs.rows as string[][];
    const hasSummary = columns.some((c) => c.calc !== "none");

    return [
      "table",
      { class: "super-table", "data-supertable": JSON.stringify({ columns, rows }) },
      ["thead", {}, ["tr", {}, ...columns.map((c) => ["th", {}, c.name])]],
      ["tbody", {}, ...rows.map((r) => ["tr", {}, ...columns.map((_, c) => ["td", {}, r[c] ?? ""])])],
      ...(hasSummary
        ? [
            [
              "tfoot",
              {},
              ["tr", {}, ...columns.map((c, i) => ["td", {}, calcText(rows.map((r) => r[i] ?? ""), c.calc)])],
            ],
          ]
        : []),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SuperTableView);
  },

  addCommands() {
    return {
      insertSuperTable:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    };
  },
});

export default SuperTable;
