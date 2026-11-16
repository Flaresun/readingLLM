import type { Chapter, ContextEnvelope } from "@readingllm/shared";
import type { ReaderAdapter } from "./types";
/**
 * Baseline adapter: any article-shaped page. Readability runs on a *clone* so
 * the page the user is reading is never mutated.
 */
export declare class GenericArticleAdapter implements ReaderAdapter {
    readonly id = "generic-article";
    readonly traversal: "none";
    matches(): boolean;
    getBookId(): Promise<string>;
    private title;
    /** Full article text, for when the viewport slice is too thin to answer. */
    private articleText;
    getEnvelope(selection: string | undefined): Promise<ContextEnvelope>;
    getOutline(): Promise<Chapter[] | null>;
    readLocator(): Promise<string>;
}
