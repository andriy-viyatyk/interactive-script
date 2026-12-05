import { recordsToCsv, type Column } from "av-grid";

type Row = Record<string, any>;

function escapeHtml(value: unknown): string {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
}

function recordsToTableHTML(rows: readonly Row[], columns: readonly Column<Row>[]): string {
    const border = "border-bottom:1px solid var(--p-border);text-align:left;padding:2px 4px";
    const head = columns.map((column) => `<th style="${border};font-weight:600">${escapeHtml(column.name ?? column.key)}</th>`).join("");
    const body = rows.map((row) => `<tr>${columns.map((column) => `<td style="${border};font-weight:400">${escapeHtml(column.formatValue?.(column, row) ?? row[String(column.key)])}</td>`).join("")}</tr>`).join("");
    return `<table style="font-family:var(--p-font-family);font-size:var(--p-font-sm);border:1px solid var(--p-border);border-collapse:collapse;background:var(--p-bg);color:var(--p-text)"><thead><tr style="background:var(--p-panel);color:var(--p-text)">${head}</tr></thead><tbody>${body}</tbody></table>`;
}

export async function copyFormatted(rows: readonly Row[], columns: readonly Column<Row>[]): Promise<void> {
    const html = recordsToTableHTML(rows, columns);
    const text = recordsToCsv(rows, columns.map((column) => String(column.key)), { delimiter: "\t" });
    try {
        if (navigator.clipboard.write && typeof ClipboardItem !== "undefined") {
            await navigator.clipboard.write([new ClipboardItem({
                "text/html": new Blob([html], { type: "text/html" }),
                "text/plain": new Blob([text], { type: "text/plain" }),
            })]);
            return;
        }
    } catch { /* Fall back to plain text when rich clipboard access is unavailable. */ }
    await navigator.clipboard.writeText(text);
}
