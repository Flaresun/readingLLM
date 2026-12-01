/** Parse an `text/event-stream` body into successive `data:` payloads. */

/** A frame arrived incomplete — the connection died mid-event. */
export class SseTruncatedError extends Error {
  constructor(readonly payload: string) {
    super("The response was cut off mid-event.");
    this.name = "SseTruncatedError";
  }
}

/**
 * Yield every `data:` payload in one frame.
 *
 * Plain (not async) generator: it does no I/O, and `yield*` delegates to a sync
 * generator from inside an async one just fine.
 */
function* handleFrame<T>(frame: string): Generator<T> {
  for (const line of frame.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload) continue;
    try {
      yield JSON.parse(payload) as T;
    } catch {
      // Raw "Unexpected end of JSON input" tells a reader nothing and looks
      // like a bug in our own code. Name the real condition instead.
      throw new SseTruncatedError(payload);
    }
  }
}
export async function* readSse<T>(response: Response): AsyncGenerator<T> {
  const body = response.body;
  if (!body) throw new Error("Response had no body to stream.");

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let split: number;
    while ((split = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, split);
      buffer = buffer.slice(split + 2);
      yield* handleFrame(frame);
    }
  }

  if (buffer) {
    yield* handleFrame(buffer);
  }
}
