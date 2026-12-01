import type { ContextEnvelope, Locator } from "@readingllm/shared";

/**
 * Runtime validation for values crossing the content-script boundary.
 *
 * A `ContentResponse` annotation is a compile-time fiction: TypeScript erases
 * at runtime and `chrome.tabs.sendMessage` validates nothing. A stale content
 * script (extension reloaded, page not) can return last week's shape, and
 * without these guards we would walk straight into `envelope.locator.ordinal`
 * on an object that has no locator.
 */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function isLocator(value: unknown): value is Locator {
  if (!isRecord(value)) return false;
  return (
    isStr(value.bookId) &&
    isStr(value.chapterId) &&
    isNum(value.charStart) &&
    isNum(value.charEnd) &&
    isNum(value.ordinal) &&
    (value.chapterTitle === undefined || isStr(value.chapterTitle))
  );
}

export function isContextEnvelope(value: unknown): value is ContextEnvelope {
  if (!isRecord(value)) return false;
  return (
    isStr(value.bookId) &&
    isStr(value.bookTitle) &&
    isStr(value.surface) &&
    isStr(value.visibleText) &&
    isStr(value.inventory) &&
    (value.selection === undefined || isStr(value.selection)) &&
    isLocator(value.locator)
  );
}

/** Human-readable reason a value failed, for logs and error messages. */
export function describeEnvelopeProblem(value: unknown): string {
  if (!isRecord(value)) return "not an object";
  const missing = (["bookId", "bookTitle", "surface", "visibleText", "inventory"] as const).filter(
    (k) => !isStr(value[k]),
  );
  if (missing.length) return `missing or non-string: ${missing.join(", ")}`;
  if (!isLocator(value.locator)) return "locator is missing or malformed";
  return "unknown shape mismatch";
}
