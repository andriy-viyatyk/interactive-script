import { parseGridNumber, type GridDataColumn } from "../../grid-columns";

export type EditableDataType = GridDataColumn["dataType"];

export interface EditColumnDraft {
    id: string;
    oldKey?: string;
    oldDataType?: EditableDataType;
    width: number;
    structured: boolean;
    visible: boolean;
    newKey: string;
    newDataType: EditableDataType;
    newName: string;
}

export type ApplyColumnsResult =
    | { ok: true; columns: GridDataColumn[]; keysChanged: boolean }
    | { ok: false; error: string };

export function createColumnDrafts(columns: readonly GridDataColumn[]): EditColumnDraft[] {
    return columns.map((column, index) => ({
        id: `column-draft-${index}`,
        oldKey: column.key,
        oldDataType: column.dataType,
        width: column.width,
        structured: Boolean(column.containsStructuredValue),
        visible: !column.hidden,
        newKey: column.key,
        newDataType: column.dataType,
        newName: column.name,
    }));
}

function convert(value: unknown, type: EditableDataType): unknown {
    if (type === "number") return parseGridNumber(value);
    if (type === "boolean") {
        if (value === null || value === undefined) return undefined;
        if (typeof value === "string" && ["false", "no", "0"].includes(value.toLowerCase())) return false;
        return Boolean(value);
    }
    if (value === null || value === undefined || !(value as { toString?: unknown }).toString) return undefined;
    return (value as { toString(): string }).toString();
}

function defineData(row: Record<string, any>, key: string, value: unknown): void {
    Object.defineProperty(row, key, { value, enumerable: true, configurable: true, writable: true });
}

export function applyColumnDrafts(
    rows: readonly Record<string, any>[],
    columns: readonly GridDataColumn[],
    drafts: readonly EditColumnDraft[],
): ApplyColumnsResult {
    const keys = new Set<string>();
    for (const draft of drafts) {
        if (!draft.newKey) return { ok: false, error: "Key is required" };
        if (keys.has(draft.newKey)) return { ok: false, error: "Duplicate key" };
        keys.add(draft.newKey);
        if (draft.newDataType !== "string" && draft.newDataType !== "number" && draft.newDataType !== "boolean") {
            return { ok: false, error: "Invalid column type" };
        }
        if (draft.structured && draft.newDataType !== draft.oldDataType) {
            return { ok: false, error: "Structured columns cannot change type" };
        }
    }

    const originalByKey = new Map(columns.map((column) => [column.key, column]));
    const sources = drafts.map((draft) => draft.oldKey ?? (originalByKey.has(draft.newKey) ? draft.newKey : undefined));
    const sourceKeys = new Set(sources.filter((key): key is string => key !== undefined));
    const deletedOrMoved = new Set(columns.map((column) => column.key).filter((key) => !drafts.some((draft) => draft.oldKey === key && draft.newKey === key && draft.newDataType === draft.oldDataType)));
    const outputColumns: GridDataColumn[] = drafts.map((draft) => {
        const original = draft.oldKey === undefined ? originalByKey.get(draft.newKey) : originalByKey.get(draft.oldKey);
        return {
            ...(original ?? { width: 100 }),
            key: draft.newKey,
            name: draft.newName || draft.newKey,
            width: draft.width ?? original?.width ?? 100,
            dataType: draft.newDataType,
            hidden: !draft.visible,
        };
    });

    // Read all source properties for a row before touching any destination. That makes swaps and
    // rename cycles safe without cloning rows or traversing the rows once per column.
    for (const row of rows) {
        const values = new Map<string, { present: boolean; value: unknown }>();
        for (const key of sourceKeys) values.set(key, { present: Object.prototype.hasOwnProperty.call(row, key), value: row[key] });
        for (const key of deletedOrMoved) {
            // A type change on the same key is overwritten in place below, so the property keeps its position.
            if (!keys.has(key) || drafts.some((draft) => draft.newKey === key && draft.oldKey !== key)) delete row[key];
        }
        drafts.forEach((draft, index) => {
            const source = sources[index];
            if (source === undefined) return;
            const original = originalByKey.get(source);
            const sourceValue = values.get(source);
            if (!sourceValue?.present) return;
            const needsConversion = draft.oldKey !== undefined && draft.newDataType !== original?.dataType;
            const value = needsConversion ? convert(sourceValue.value, draft.newDataType) : sourceValue.value;
            if (value === undefined) delete row[draft.newKey];
            else defineData(row, draft.newKey, value);
        });
    }

    const keysChanged = columns.length !== outputColumns.length || columns.some((column, index) => column.key !== outputColumns[index]?.key);
    return { ok: true, columns: outputColumns, keysChanged };
}
