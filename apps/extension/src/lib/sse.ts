/** Parse an `text/event-stream` body into successive `data:` payloads. */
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
      for (const line of frame.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload) yield JSON.parse(payload) as T;
      }
    }
  }

  if (buffer.trim()) {
    for (const line of buffer.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload) {
          try {
            yield JSON.parse(payload) as T
          } catch (err) {
            return
          }
        };
      }
  } 

  // TODO(human): flush whatever is left once the stream ends.
  // Goal: if the server's final frame arrives without its terminating blank
  //   line, the event in `buffer` must still be yielded instead of silently
  //   discarded. Losing it means losing `done`/`usage` — the events that clear
  //   the panel's busy state — so the UI hangs with no error.
  // Inputs/outputs: no new parameters. Read the `buffer` that survives the
  //   `while` loop above and `yield` any complete event(s) still in it.
  //   Yield order must stay first-in-first-out with the loop above.
  // Concepts: TextDecoder's final flush (calling decode() with no arguments
  //   emits any buffered partial multi-byte character); SSE frame vs line
  //   structure; why a stream reader must not depend on the sender's framing.
  // Edge cases: buffer empty (common — emit nothing, never throw); buffer is
  //   only whitespace/newlines; buffer holds MORE than one frame; buffer holds
  //   a genuinely truncated JSON payload (a half-written frame from a dropped
  //   connection — this must not crash the caller); a trailing frame that has
  //   no `data:` line at all (comments/heartbeats start with `:`).
  // Hints available: ask for hint 1 / 2 / 3
}
