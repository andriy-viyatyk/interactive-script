import { StringDecoder } from "string_decoder";

/** Decodes a stream incrementally and emits complete physical lines. */
export class LineReader {
    private readonly decoder = new StringDecoder("utf8");
    private fragments: string[] = [];
    private ended = false;

    constructor(private readonly onLine: (line: string) => void) {}

    write(data: Buffer): void {
        if (this.ended) return;
        this.scan(this.decoder.write(data));
    }

    end(): void {
        if (this.ended) return;
        this.ended = true;
        this.scan(this.decoder.end());
        if (this.fragments.length) {
            const tail = this.fragments.join("");
            this.fragments = [];
            if (tail.length) this.onLine(tail);
        }
    }

    /** Takes the current unterminated physical line without ending it. */
    takeTail(): string {
        const tail = this.fragments.join("");
        this.fragments = [];
        return tail;
    }

    /** Restores text to the current unterminated physical line. */
    restoreTail(tail: string): void {
        if (tail) this.fragments = [tail];
    }

    private scan(text: string): void {
        let start = 0;
        let newline = text.indexOf("\n");
        while (newline !== -1) {
            if (newline > start) this.fragments.push(text.slice(start, newline));
            let line = this.fragments.join("");
            this.fragments = [];
            if (line.endsWith("\r")) line = line.slice(0, -1);
            this.onLine(line);
            start = newline + 1;
            newline = text.indexOf("\n", start);
        }
        if (start < text.length) this.fragments.push(text.slice(start));
    }
}
