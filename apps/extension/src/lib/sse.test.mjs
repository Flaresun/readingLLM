/**
 * Behaviour spec for readSse(). Run it with:
 *   node apps/extension/src/lib/sse.test.mjs
 *
 * These tests describe WHAT the reader must do, not how. Cases 4 and 5 fail
 * until the TODO(human) flush in sse.ts is implemented.
 */
import { readSse } from "./sse.ts";

const enc = new TextEncoder();
const streamOf = (chunks) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const s of chunks) c.enqueue(enc.encode(s));
        c.close();
      },
    }),
  );

async function collect(chunks) {
  const out = [];
  try {
    for await (const ev of readSse(streamOf(chunks))) out.push(ev);
    return { out, threw: null };
  } catch (e) {
    return { out, threw: e.constructor.name };
  }
}

const CASES = [
  {
    name: "1. two whole frames in one chunk",
    chunks: ['data: {"t":"delta","text":"Hi"}\n\ndata: {"t":"done","stopReason":"end_turn"}\n\n'],
    expect: { out: [{ t: "delta", text: "Hi" }, { t: "done", stopReason: "end_turn" }], threw: null },
  },
  {
    name: "2. one frame split mid-JSON across chunks",
    chunks: ['data: {"t":"delta","text":"Hel', 'lo"}\n\n'],
    expect: { out: [{ t: "delta", text: "Hello" }], threw: null },
  },
  {
    name: "3. multi-byte char split across chunks (em-dash)",
    // The 3 UTF-8 bytes of "—" are cut in half between the two chunks.
    raw: true,
    chunks: (() => {
      const whole = enc.encode('data: {"t":"delta","text":"a\u2014b"}\n\n');
      const cut = whole.indexOf(0xe2) + 1; // 0xe2 starts the em-dash
      return [whole.slice(0, cut), whole.slice(cut)];
    })(),
    expect: { out: [{ t: "delta", text: "a\u2014b" }], threw: null },
  },
  {
    name: "4. FINAL frame missing its terminating blank line",
    chunks: ['data: {"t":"delta","text":"Hi"}\n\ndata: {"t":"done","stopReason":"end_turn"}'],
    expect: { out: [{ t: "delta", text: "Hi" }, { t: "done", stopReason: "end_turn" }], threw: null },
  },
  {
    // A truncated final frame must REPORT itself, not be swallowed. The events
    // before it still have to arrive, and the caller must be able to tell the
    // stream died — otherwise `done` never reaches the panel and the UI hangs.
    name: "5. truncated final frame reports an error after yielding good events",
    chunks: ['data: {"t":"delta","text":"Hi"}\n\ndata: {"t":"del'],
    expect: { out: [{ t: "delta", text: "Hi" }], threw: "any" },
  },
  {
    name: "6. empty stream yields nothing",
    chunks: [],
    expect: { out: [], threw: null },
  },
  {
    name: "7. heartbeat comment lines are ignored",
    chunks: [': keep-alive\n\ndata: {"t":"done","stopReason":"end_turn"}\n\n'],
    expect: { out: [{ t: "done", stopReason: "end_turn" }], threw: null },
  },
];

const rawStreamOf = (byteChunks) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const b of byteChunks) c.enqueue(b);
        c.close();
      },
    }),
  );

let pass = 0;
for (const c of CASES) {
  let got;
  if (c.raw) {
    const out = [];
    try {
      for await (const ev of readSse(rawStreamOf(c.chunks))) out.push(ev);
      got = { out, threw: null };
    } catch (e) {
      got = { out, threw: e.constructor.name };
    }
  } else {
    got = await collect(c.chunks);
  }
  // "any" means "it threw something recognizable" — don't pin the class.
  const seen = c.expect.threw === "any" && got.threw ? { ...got, threw: "any" } : got;
  const ok = JSON.stringify(seen) === JSON.stringify(c.expect);
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.name}`);
  if (!ok) {
    console.log(`        expected ${JSON.stringify(c.expect)}`);
    console.log(`        got      ${JSON.stringify(got)}`);
  }
}
console.log(`\n${pass}/${CASES.length} passing`);
