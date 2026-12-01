/** Parse an `text/event-stream` body into successive `data:` payloads. */
/** A frame arrived incomplete — the connection died mid-event. */
export declare class SseTruncatedError extends Error {
  readonly payload: string;
  constructor(payload: string);
}
export declare function readSse<T>(response: Response): AsyncGenerator<T>;
