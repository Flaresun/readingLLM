import type { ReaderAdapter } from "./types";
import { GenericArticleAdapter } from "./generic";

/**
 * First match wins, so order is most-specific-first.
 * M2 inserts PdfAdapter; the SerialNovelAdapter and its per-site
 * `overrides.json` land alongside it.
 */
const ADAPTERS: ReaderAdapter[] = [new GenericArticleAdapter()];

export function pickAdapter(): ReaderAdapter {
  const url = new URL(location.href);
  return ADAPTERS.find((a) => a.matches(url, document)) ?? ADAPTERS[ADAPTERS.length - 1]!;
}
