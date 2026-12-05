import { ViewMessage } from "../../shared/ViewMessage";
import { isWindowGridCommand, isWindowTextCommand } from "../../shared/commands/window";
import { isFileOpenCommand } from "../../shared/commands/file-open";
import { isFileSaveCommand } from "../../shared/commands/file-save";
import { isFileOpenFolderCommand } from "../../shared/commands/file-openFolder";
import { isFileExistsCommand } from "../../shared/commands/file-exists";
import {
    handleFileExistsCommand,
    handleFileOpenCommand,
    handleFileOpenFolderCommand,
    handleFileSaveCommand,
    handleWindowGridCommand,
    handleWindowTextCommand,
} from "./common-commands";

type HostCommandHandler = (
    message: ViewMessage<any>,
    reply: (message: ViewMessage<any>) => void
) => void;

const hostCommandHandlers = new Map<string, HostCommandHandler>([
    ["window.grid", (message) => {
        if (isWindowGridCommand(message)) handleWindowGridCommand(message);
    }],
    ["window.text", (message) => {
        if (isWindowTextCommand(message)) handleWindowTextCommand(message);
    }],
    ["file.open", (message, reply) => {
        if (isFileOpenCommand(message)) handleFileOpenCommand(message, reply);
    }],
    ["file.save", (message, reply) => {
        if (isFileSaveCommand(message)) handleFileSaveCommand(message, reply);
    }],
    ["file.openFolder", (message, reply) => {
        if (isFileOpenFolderCommand(message)) handleFileOpenFolderCommand(message, reply);
    }],
    ["file.exists", (message, reply) => {
        if (isFileExistsCommand(message)) handleFileExistsCommand(message, reply);
    }],
]);

export function handleHostCommand(
    message: ViewMessage<any>,
    reply: (message: ViewMessage<any>) => void
): boolean {
    const handler = message?.command ? hostCommandHandlers.get(message.command) : undefined;
    if (!handler) return false;
    handler(message, reply);
    return true;
}
