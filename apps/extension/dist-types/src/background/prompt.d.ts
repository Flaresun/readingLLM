import type { ContextEnvelope } from "@readingllm/shared";
export declare const SYSTEM_PROMPT: string;
/** Wrap the question in the context envelope the reader's page produced. */
export declare function buildUserMessage(question: string, env: ContextEnvelope): string;
