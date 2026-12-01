import type { ContextEnvelope, Locator } from "@readingllm/shared";
export declare function isLocator(value: unknown): value is Locator;
export declare function isContextEnvelope(value: unknown): value is ContextEnvelope;
/** Human-readable reason a value failed, for logs and error messages. */
export declare function describeEnvelopeProblem(value: unknown): string;
