import { Readability } from "@mozilla/readability";
import type { Chapter, ContextEnvelope, Locator } from "@readingllm/shared";
import type { ReaderAdapter } from "./types";
import { visibleText } from "./visible";

/** Strip tracking/pagination noise so the same page always gets one bookId. */
function normalizedUrl(url: URL): string {
  const clean = new URL(url.href);
  clean.hash = "";
  for (const key of [...clean.searchParams.keys()]) {
    if (/^(utm_|fbclid|gclid|ref|share)/i.test(key)) clean.searchParams.delete(key);
  }
  return clean.href;
}

/**
 * Baseline adapter: any article-shaped page. Readability runs on a *clone* so
 * the page the user is reading is never mutated.
 */
export class GenericArticleAdapter implements ReaderAdapter {
  readonly id = "generic-article";
  readonly traversal = "none" as const;

  matches(): boolean {
    return true; // last resort in the registry
  }

  async getBookId(): Promise<string> {
    return normalizedUrl(new URL(location.href));
  }

  private title(): string {
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[property="og:title"], meta[name="citation_title"]',
    );
    return meta?.content?.trim() || document.title || location.hostname;
  }

  /** Full article text, for when the viewport slice is too thin to answer. */
  private articleText(): string {
    try {
      const clone = document.cloneNode(true) as Document;
      const parsed = new Readability(clone).parse();
      return parsed?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    } catch {
      return "";
    }
  }

  async getEnvelope(selection: string | undefined): Promise<ContextEnvelope> {
    const bookId = await this.getBookId();
    const seen = visibleText();
    const article = this.articleText();

    // Prefer what's on screen; fall back to the parsed article when the
    // viewport yielded almost nothing (lazy-rendered or image-heavy pages).
    const text = seen.length > 400 ? seen : article.slice(0, 12_000) || seen;

    const locator: Locator = {
      bookId,
      chapterId: new URL(bookId).pathname || "/",
      chapterTitle: this.title(),
      charStart: 0,
      charEnd: text.length,
      ordinal: 1,
    };

    return {
      bookId,
      bookTitle: this.title(),
      surface: this.id,
      ...(selection ? { selection } : {}),
      visibleText: text,
      locator,
      inventory: [
        `surface: ${this.id}`,
        `traversal: ${this.traversal}`,
        "indexed: none (book memory lands in M3)",
        article ? `article length: ~${article.length} chars` : "article: unparsed",
      ].join(" · "),
    };
  }

  async getOutline(): Promise<Chapter[] | null> {
    return null;
  }

  async readLocator(): Promise<string> {
    // No traversal on a single article: the envelope already carries the text.
    return this.articleText();
  }
}
