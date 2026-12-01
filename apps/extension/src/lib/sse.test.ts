import { describe, expect, it } from "vitest";
import { readSse, SseTruncatedError } from "./sse";

const enc = new TextEncoder();

const streamOf = (chunks: (string | Uint8Array)[]) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const s of chunks) c.enqueue(typeof s === "string" ? enc.encode(s) : s);
        c.close();
      },
    }),
  );

async function collect(chunks: (string | Uint8Array)[]) {
  const out: unknown[] = [];
  try {
    for await (const ev of readSse(streamOf(chunks))) out.push(ev);
    return { out, threw: null as string | null };
  } catch (e) {
    return { out, threw: (e as Error).name };
  }
}

const delta = (text: string) => ({ t: "delta", text });
const done = { t: "done", stopReason: "end_turn" };

describe("readSse", () => {
  it("reads two whole frames from one chunk", async () => {
    const { out, threw } = await collect([
      'data: {"t":"delta","text":"Hi"}\n\ndata: {"t":"done","stopReason":"end_turn"}\n\n',
    ]);
    expect(threw).toBeNull();
    expect(out).toEqual([delta("Hi"), done]);
  });

  // Network chunk boundaries have nothing to do with message boundaries.
  it("reassembles a frame split mid-JSON across chunks", async () => {
    const { out } = await collect(['data: {"t":"delta","text":"Hel', 'lo"}\n\n']);
    expect(out).toEqual([delta("Hello")]);
  });

  it("reassembles a multi-byte character split across chunks", async () => {
    const whole = enc.encode('data: {"t":"delta","text":"a—b"}\n\n');
    const cut = whole.indexOf(0xe2) + 1; // 0xe2 starts the em-dash
    const { out } = await collect([whole.slice(0, cut), whole.slice(cut)]);
    expect(out).toEqual([delta("a—b")]);
  });

  // The flush: without it the final event — `done`/`usage` — is lost and the
  // panel's busy state never clears.
  it("yields a final frame that is missing its terminating blank line", async () => {
    const { out, threw } = await collect([
      'data: {"t":"delta","text":"Hi"}\n\ndata: {"t":"done","stopReason":"end_turn"}',
    ]);
    expect(threw).toBeNull();
    expect(out).toEqual([delta("Hi"), done]);
  });

  it("reports a truncated final frame after yielding the good events", async () => {
    const { out, threw } = await collect(['data: {"t":"delta","text":"Hi"}\n\ndata: {"t":"del']);
    expect(out).toEqual([delta("Hi")]);
    expect(threw).toBe(SseTruncatedError.name);
  });

  it("yields nothing for an empty stream", async () => {
    expect(await collect([])).toEqual({ out: [], threw: null });
  });

  it("ignores heartbeat comment lines", async () => {
    const { out } = await collect([
      ': keep-alive\n\ndata: {"t":"done","stopReason":"end_turn"}\n\n',
    ]);
    expect(out).toEqual([done]);
  });
});
