import { recordsToCsv } from "av-grid";
import { Column } from "../../controls/AVGrid/avGridTypes";

const escapeHtml = (value: unknown): string =>
    String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#x27;");

const cellStyle =
    "border:none;border-bottom:solid 1px silver;text-align:left;padding:2px 4px";

export function recordsToTableHTML(rows: readonly any[], columns: Column[]): string {
    const header = columns
        .map(
            (column) =>
                `<th style="${cellStyle};font-weight:600">${escapeHtml(column.name)}</th>`
        )
        .join("");
    const body = rows
        .map(
            (row) =>
                `<tr style="color:black">${columns
                    .map(
                        (column) =>
                            `<td style="${cellStyle};font-weight:400">${escapeHtml(row[column.key]?.toString())}</td>`
                    )
                    .join("")}</tr>`
        )
        .join("");

    return `<table style="font-family:Open Sans sans-serif;font-size:12px;border:solid 1px silver;border-collapse:collapse;background-color:white"><thead><tr style="background-color:lightgray;color:black">${header}</tr></thead><tbody>${body}</tbody></table>`;
}

export async function recordsToClipboardFormatted(rows: readonly any[], columns: Column[]) {
    const formatted = recordsToTableHTML(rows, columns);
    const text = recordsToCsv(rows, columns.map((column) => column.key.toString()), {
        delimiter: "\t",
    });

    if (Object.prototype.hasOwnProperty.call(Clipboard.prototype, "write")) {
        await navigator.clipboard.write([
            new ClipboardItem({
                "text/html": new Blob([formatted], { type: "text/html" }),
                "text/plain": new Blob([text], { type: "text/plain" }),
            }),
        ]);
    } else {
        await navigator.clipboard.writeText(text);
    }
}
