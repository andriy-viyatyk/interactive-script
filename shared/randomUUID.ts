let fallback: (() => string) | undefined;

export function setRandomUUIDFallback(fn: () => string): void {
    fallback = fn;
}

export function randomUUID(): string {
    const webCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (webCrypto?.randomUUID) return webCrypto.randomUUID();
    if (fallback) return fallback();
    throw new Error("crypto.randomUUID is unavailable");
}
