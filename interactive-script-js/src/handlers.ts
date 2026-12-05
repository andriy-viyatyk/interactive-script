import * as readline from "readline";
import * as fs from "fs";
import * as path from "path";
import * as util from "util";

import { ViewMessage } from "../../shared/ViewMessage";
import commands from "../../shared/commands";
import helloCommand from "../../shared/commands/hello";
import { PROTOCOL_VERSION } from "../../shared/protocol";
import { messageFromString, messageToString } from "./utils";

let helloSent = false;
const writeRealStdout = process.stdout.write.bind(process.stdout);

function rawWrite(message: ViewMessage): void {
    writeRealStdout(`${messageToString(message)}\n`);
}

function libraryVersion(): string {
    let directory = __dirname;
    while (true) {
        const packagePath = path.join(directory, "package.json");
        try {
            const metadata = JSON.parse(fs.readFileSync(packagePath, "utf8")) as { name?: string; version?: string };
            if (metadata.name === "interactive-script-js" && typeof metadata.version === "string" && metadata.version.length > 0) {
                return metadata.version;
            }
        } catch { /* Keep searching parent directories. */ }
        const parent = path.dirname(directory);
        if (parent === directory) return "unknown";
        directory = parent;
    }
}

function writeCommand(message: ViewMessage): void {
    if (!helloSent) {
        helloSent = true;
        rawWrite(helloCommand({ protocol: PROTOCOL_VERSION, library: "js", version: libraryVersion() }));
    }
    rawWrite(message);
}

export function send<T extends ViewMessage>(message: T): T {
    writeCommand(message);
    return message;
}

type ResponseHandlerResolve = (message: ViewMessage) => void;
type SubscriptionEntry = { callback: ResponseHandlerResolve; commandId: string; stream?: "log" | "error"; offFactory?: (commandId: string) => ViewMessage; active: boolean };
function setStdinReferenced(referenced: boolean) {
    const stream = process.stdin;
    if (referenced) {
        if ("ref" in stream && typeof stream.ref === "function") stream.ref();
    } else {
        if ("unref" in stream && typeof stream.unref === "function") stream.unref();
    }
}

class ResponseHandler {
    private rl: readline.Interface | undefined;
    private readonly commandMap: Map<string, ResponseHandlerResolve | SubscriptionEntry> = new Map();
    private readonly consoleSubscriptions: Partial<Record<"log" | "error", SubscriptionEntry>> = {};

    private createRl() {
        if (!this.rl) {
            setStdinReferenced(true);
            this.rl = readline.createInterface({
                input: process.stdin,
                output: process.stdout,
            });
            const reader = this.rl;
            reader.on("line", this.onLine);
            reader.once("close", () => {
                if (this.rl === reader) {
                    this.rl = undefined;
                    if (this.commandMap.size > 0) {
                        // EOF cannot answer pending requests. Leave their promises unresolved,
                        // but release the closed reader and its stdin handle.
                        this.commandMap.clear();
                    }
                    setStdinReferenced(false);
                }
            });
        }
    }

    private closeRlIfIdle() {
        if (this.rl && this.commandMap.size === 0) {
            this.rl.close();
            this.rl = undefined;
            setStdinReferenced(false);
        }
    }

    private readonly onLine = (line: string) => {
        const message = messageFromString(line);
        if (message) {
            const entry = this.commandMap.get(message.commandId);
            if (typeof entry === "function") {
                if (!message.isEvent) {
                    this.commandMap.delete(message.commandId);
                }
                entry(message);
                this.closeRlIfIdle();
            } else if (entry?.active) {
                if (entry.stream) {
                    this.withConsoleGuard(() => entry.callback(message));
                } else {
                    entry.callback(message);
                }
            }
        }
    }

    send = <T>(message: ViewMessage<T>): Promise<ViewMessage<T>> => {
        return new Promise<ViewMessage<T>>((resolve) => {
            this.createRl();
            this.commandMap.set(message.commandId, resolve);
            writeCommand(message);
        });
    }

    private withConsoleGuard(callback: () => void): void {
        const previousLog = console.log;
        const previousError = console.error;
        console.log = (...args: unknown[]) => { send(commands.log.log(util.format(...args))); };
        console.error = (...args: unknown[]) => { send(commands.log.error(util.format(...args))); };
        try {
            callback();
        } finally {
            console.log = previousLog;
            console.error = previousError;
        }
    }

    subscribe = <T>(message: ViewMessage<T>, update: (message: ViewMessage<T>) => any, offFactory?: (commandId: string) => ViewMessage, consoleStream?: "log" | "error") => {
        this.createRl();
        const messageToSend = { ...message, isEvent: true };
        const entry: SubscriptionEntry = { callback: update, commandId: message.commandId, offFactory, stream: consoleStream, active: true };
        if (consoleStream) {
            const previous = this.consoleSubscriptions[consoleStream];
            if (previous) this.retireSubscription(previous);
            this.consoleSubscriptions[consoleStream] = entry;
        }
        this.commandMap.set(message.commandId, entry);
        writeCommand(messageToSend);

        return {
            unsubscribe: () => {
                if (!entry.active) return;
                this.retireSubscription(entry);
                this.closeRlIfIdle();
            }
        }
    }

    private retireSubscription(entry: SubscriptionEntry): void {
        if (!entry.active) return;
        entry.active = false;
        for (const [commandId, candidate] of this.commandMap) {
            if (candidate === entry) this.commandMap.delete(commandId);
        }
        if (entry.stream && this.consoleSubscriptions[entry.stream] === entry) delete this.consoleSubscriptions[entry.stream];
        if (entry.offFactory) writeCommand(entry.offFactory(entry.commandId));
    }
}

export const responseHandler = new ResponseHandler();
