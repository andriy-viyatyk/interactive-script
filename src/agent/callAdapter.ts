import type { IAiVisible, ICallRequest, ICallResult } from "./aiVisionLoader";
import { loadAiVision } from "./aiVisionLoader";

type AdapterOptions = {
    root: IAiVisible;
    isEnabled: () => boolean;
    isTrusted: () => boolean;
};

type CallResult = {
    path: string;
    result?: unknown;
    error?: string;
    code?: string;
    hint?: string;
    truncated?: boolean;
    totalLength?: number;
    shown?: number;
    total?: number;
    resolvedUpTo?: string;
};

const DEFAULT_MAX_LENGTH = 20_000;
const MAX_MAX_LENGTH = 100_000;
const MAX_PATH_LENGTH = 4_096;
const MAX_ARGUMENT_BYTES = 100_000;

function errorResult(path: string, error: string, code: string): CallResult {
    return { path, error, code };
}

function codedError(error: unknown, fallback: string): { message: string; code: string } {
    if (error && typeof error === "object") {
        const candidate = error as { message?: unknown; code?: unknown };
        return {
            message: typeof candidate.message === "string" ? candidate.message : String(error),
            code: typeof candidate.code === "string" && candidate.code ? candidate.code : fallback,
        };
    }
    return { message: String(error), code: fallback };
}

function safeSize(value: unknown): number {
    const serialized = JSON.stringify(value, (_key, nested) => {
        if (nested === undefined || typeof nested === "function" || typeof nested === "symbol" || typeof nested === "bigint") {
            throw new Error("Value is not JSON serializable.");
        }
        return nested;
    });
    if (serialized === undefined) throw new Error("Value is not JSON serializable.");
    return Buffer.byteLength(serialized, "utf8");
}

function normalizeInput(first: unknown, rest: unknown[]): { request: ICallRequest; acting: boolean } | CallResult {
    let path = "";
    let args: unknown[] | undefined;
    let value: unknown;
    let maxLength = DEFAULT_MAX_LENGTH;
    let hasArgs = false;
    let hasValue = false;

    if (first === undefined && rest.length === 0) {
        // Empty call asks for the root overview.
    } else if (typeof first === "string") {
        if (rest.length > 1) return errorResult(first, "Expected at most a path and an args array.", "invalid-input");
        path = first;
        if (rest.length === 1) {
            hasArgs = true;
            if (!Array.isArray(rest[0])) return errorResult(path, "args must be an array.", "invalid-input");
            args = rest[0] as unknown[];
        }
    } else if (first && typeof first === "object" && !Array.isArray(first)) {
        const input = first as Record<string, unknown>;
        if (Object.prototype.hasOwnProperty.call(input, "path")) {
            if (typeof input.path !== "string") return errorResult("", "path must be a string.", "invalid-input");
            path = input.path;
        }
        if (Object.prototype.hasOwnProperty.call(input, "args")) {
            hasArgs = true;
            if (!Array.isArray(input.args)) return errorResult(path, "args must be an array.", "invalid-input");
            args = input.args;
        }
        if (Object.prototype.hasOwnProperty.call(input, "value")) {
            hasValue = true;
            value = input.value;
            if (value === undefined) return errorResult(path, "value cannot be undefined.", "invalid-input");
        }
        if (hasArgs && hasValue) return errorResult(path, "args and value cannot be used together.", "invalid-input");
        if (Object.prototype.hasOwnProperty.call(input, "maxLength")) {
            if (typeof input.maxLength !== "number" || !Number.isInteger(input.maxLength) || input.maxLength <= 0) {
                return errorResult(path, "maxLength must be a positive integer.", "invalid-input");
            }
            maxLength = Math.min(input.maxLength, MAX_MAX_LENGTH);
        }
    } else {
        return errorResult("", "Expected a path string or call object.", "invalid-input");
    }

    if (path.length > MAX_PATH_LENGTH) return errorResult(path.slice(0, 80), "Path exceeds 4096 characters.", "invalid-input");
    if (rest.length > 0 && typeof first !== "string") return errorResult(path, "Unexpected positional arguments.", "invalid-input");
    try {
        if (hasArgs && safeSize(args) > MAX_ARGUMENT_BYTES) return errorResult(path, "args exceed 100000 UTF-8 bytes.", "invalid-input");
        if (hasValue && safeSize(value) > MAX_ARGUMENT_BYTES) return errorResult(path, "value exceeds 100000 UTF-8 bytes.", "invalid-input");
    } catch (error) {
        return errorResult(path, codedError(error, "invalid-input").message, "invalid-input");
    }

    return {
        request: { path, ...(hasArgs ? { args } : {}), ...(hasValue ? { value } : {}), maxLength },
        acting: hasArgs || hasValue,
    };
}

function resultObject(result: ICallResult, maxLength: number): CallResult {
    const output: CallResult = { path: result.path };
    for (const key of ["result", "error", "code", "truncated", "totalLength", "shown", "total", "resolvedUpTo"] as const) {
        const value = result[key];
        if (value !== undefined) (output as Record<string, unknown>)[key] = value;
    }
    if (typeof output.result === "string" && output.result.length > maxLength) {
        const totalLength = output.result.length;
        output.result = output.result.slice(0, maxLength);
        output.truncated = true;
        output.totalLength = totalLength;
        output.shown = maxLength;
    }
    if (result.hint) {
        output.hint = result.hint.text;
        if (output.hint.length > maxLength) {
            const totalLength = output.hint.length;
            output.hint = output.hint.slice(0, maxLength);
            if (!output.truncated) {
                output.truncated = true;
                output.totalLength = totalLength;
                output.shown = maxLength;
            }
        }
    }
    return JSON.parse(JSON.stringify(output)) as CallResult;
}

export function createCallAdapter(options: AdapterOptions) {
    return async (...raw: unknown[]): Promise<CallResult> => {
        let parsed: ReturnType<typeof normalizeInput>;
        try {
            if (!options.isEnabled()) {
                const disabledPath = typeof raw[0] === "string" ? raw[0] : raw[0] && typeof raw[0] === "object" && typeof (raw[0] as Record<string, unknown>).path === "string" ? (raw[0] as Record<string, string>).path : "";
                return errorResult(disabledPath, "Refused: interactiveScript.agentAccess is disabled.", "disabled");
            }
            parsed = normalizeInput(raw[0], raw.slice(1));
            if (!("request" in parsed)) return parsed;
            const { request, acting } = parsed;

            const vision = await loadAiVision();
            let acts = acting;
            try {
                if (request.path.length > MAX_PATH_LENGTH) acts = true;
                else acts ||= vision.parsePath(request.path).some((segment) => segment.type === "call");
            } catch {
                // Let the resolver return the canonical parse error for trusted callers.
            }
            if (acts && !options.isTrusted()) {
                const displayPath = request.path || "(no path)";
                return errorResult(request.path, `Refused: "${displayPath}" would run a method or assign a value, and this workspace is not trusted (Restricted Mode). Trust the workspace to allow it. Reading and $help still work.`, "restricted");
            }

            const resolved = await vision.resolveCall(options.root, request, new Set());
            if (resolved.error && !resolved.code) {
                const parseError = resolved.error.startsWith("Invalid path:");
                resolved.code = parseError ? "invalid-input" : "member-error";
            }
            return resultObject(resolved, request.maxLength ?? DEFAULT_MAX_LENGTH);
        } catch (error) {
            const path = typeof raw[0] === "string" ? raw[0].slice(0, 80) : "";
            const failure = codedError(error, "member-error");
            return errorResult(path, failure.message, failure.code);
        }
    };
}
