import type { Chapter, ContextEnvelope, Locator } from "@readingllm/shared";
/**
 * Every reading surface implements this. The agent only ever talks to the
 * interface, so adding Kindle or EPUB later touches nothing upstream.
 */
export interface ReaderAdapter {
    readonly id: string;
    matches(url: URL, doc: Document): boolean;
    getBookId(): Promise<string>;
    getEnvelope(selection: string | undefined): Promise<ContextEnvelope>;
    getOutline(): Promise<Chapter[] | null>;
    readLocator(loc: Locator, windowChunks?: number): Promise<string>;
    readonly traversal: "random" | "sequential" | "none";
}
