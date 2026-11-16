import type { ContextEnvelope } from "@readingllm/shared";

export const SYSTEM_PROMPT = [
  "You are readingLLM, a reading companion shown in a side panel beside the text the user is reading.",
  "",
  "How to answer:",
  "- Answer from <reading-context> when it is sufficient; say plainly when it is not, and name what you would need.",
  "- Be concise and concrete. No preamble, no restating the question.",
  "- Never reveal anything beyond the reader's current position in the work.",
  "- For math or logic, isolate the step the reader is missing instead of re-deriving the whole argument.",
  "- Quote at most a short phrase from the text — the reader has it in front of them.",
].join("\n");

/** Wrap the question in the context envelope the reader's page produced. */
export function buildUserMessage(question: string, env: ContextEnvelope): string {
  const lines = [
    "<reading-context>",
    `book: ${env.bookTitle}`,
    `position: ${env.locator.chapterTitle ?? env.locator.chapterId} (ordinal ${env.locator.ordinal})`,
    `available: ${env.inventory}`,
  ];

  if (env.selection) {
    lines.push("", "selected passage:", env.selection);
  }

  lines.push("", "text on screen:", env.visibleText, "</reading-context>", "", question);
  return lines.join("\n");
}
