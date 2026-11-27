/** Parse an `text/event-stream` body into successive `data:` payloads. */

async function* handleFrame<T>(frame:string): AsyncGenerator<T> {
  for (const line of frame.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (payload) yield JSON.parse(payload) as T;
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
      yield* handleFrame(frame)
    }
  }

  if (buffer) {
     yield* handleFrame(buffer)
  }

}
