/** Parse an `text/event-stream` body into successive `data:` payloads. */
export declare function readSse<T>(response: Response): AsyncGenerator<T>;
