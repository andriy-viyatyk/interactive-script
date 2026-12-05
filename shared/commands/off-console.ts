import { newMessage, ViewMessage } from "../ViewMessage";

export interface OffConsoleCommand extends ViewMessage<undefined> {
    command: "off.console.log" | "off.console.error";
}

export function isOffConsoleCommand(message: ViewMessage): message is OffConsoleCommand {
    return message.command === "off.console.log" || message.command === "off.console.error";
}

export function isOffConsoleLogCommand(message: ViewMessage): message is OffConsoleCommand {
    return message.command === "off.console.log";
}

export function isOffConsoleErrorCommand(message: ViewMessage): message is OffConsoleCommand {
    return message.command === "off.console.error";
}

export default {
    log: (commandId: string) => newMessage("off.console.log", undefined, commandId) as OffConsoleCommand,
    error: (commandId: string) => newMessage("off.console.error", undefined, commandId) as OffConsoleCommand,
};
