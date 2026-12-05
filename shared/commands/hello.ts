import { newMessage, ViewMessage } from "../ViewMessage";

export type ProtocolLibrary = "js" | "python" | "powershell";

export interface HelloData {
    protocol: number;
    library: ProtocolLibrary;
    version: string;
}

export interface HelloCommand extends ViewMessage<HelloData> {
    command: "hello";
    commandId: string;
    data: HelloData;
}

export function isHelloCommand(message: unknown): message is HelloCommand {
    if (typeof message !== "object" || message === null || Array.isArray(message)) return false;
    const candidate = message as Record<string, unknown>;
    if (candidate.command !== "hello" || typeof candidate.commandId !== "string" || candidate.commandId.length === 0) return false;
    const data = candidate.data;
    if (typeof data !== "object" || data === null || Array.isArray(data)) return false;
    const helloData = data as Record<string, unknown>;
    return typeof helloData.protocol === "number" &&
        Number.isSafeInteger(helloData.protocol) &&
        helloData.protocol > 0 &&
        (helloData.library === "js" || helloData.library === "python" || helloData.library === "powershell") &&
        typeof helloData.version === "string" && helloData.version.length > 0;
}

export default function helloCommand(data: HelloData): HelloCommand {
    return newMessage("hello", data) as HelloCommand;
}
