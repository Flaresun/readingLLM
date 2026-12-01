import { describe, expect, it, vi } from "vitest";
import { createPortManager, type PortLike } from "./portManager";
import type { BackgroundMessage } from "@readingllm/shared";

/** A fake port we can kill on demand, recording everything posted to it. */
function fakePort() {
  const posted: unknown[] = [];
  let messageCb: ((m: unknown) => void) | null = null;
  let disconnectCb: (() => void) | null = null;
  let alive = true;

  const port: PortLike = {
    postMessage(m) {
      if (!alive) throw new Error("Attempting to use a disconnected port object.");
      posted.push(m);
    },
    disconnect() {
      alive = false;
    },
    onMessage: { addListener: (cb) => void (messageCb = cb) },
    onDisconnect: { addListener: (cb) => void (disconnectCb = cb) },
  };

  return {
    port,
    posted,
    get alive() {
      return alive;
    },
    /** Simulate the service worker being evicted. */
    kill() {
      alive = false;
      disconnectCb?.();
    },
    emit(event: BackgroundMessage) {
      messageCb?.(event);
    },
  };
}

function harness() {
  const ports: ReturnType<typeof fakePort>[] = [];
  const events: BackgroundMessage[] = [];
  const onReconnect = vi.fn();
  const manager = createPortManager({
    connect: () => {
      const p = fakePort();
      ports.push(p);
      return p.port;
    },
    onEvent: (e) => events.push(e),
    onReconnect,
  });
  return { ports, events, onReconnect, manager };
}

const ask = { t: "ask", question: "Who is she?", preset: "quick" } as const;

describe("PortManager", () => {
  it("delivers a message over the live port", () => {
    const h = harness();
    h.manager.send({ ...ask });
    expect(h.ports).toHaveLength(1);
    expect(h.ports[0]!.posted).toEqual([{ ...ask }]);
  });

  it("forwards incoming events to onEvent", () => {
    const h = harness();
    h.manager.send({ ...ask });
    h.ports[0]!.emit({ t: "delta", text: "Hi" });
    expect(h.events).toEqual([{ t: "delta", text: "Hi" }]);
  });

  it("reconnects when the worker is evicted, instead of throwing", () => {
    const h = harness();
    h.manager.send({ ...ask });
    h.ports[0]!.emit({ t: "done", stopReason: "end_turn" }); // nothing pending
    h.ports[0]!.kill();

    expect(() => h.manager.send({ ...ask, question: "And him?" })).not.toThrow();
    expect(h.ports).toHaveLength(2);
    expect(h.ports[1]!.posted).toEqual([{ ...ask, question: "And him?" }]);
  });

  // The bug this whole TODO exists for.
  it("replays an in-flight ask exactly once after eviction", () => {
    const h = harness();
    h.manager.send({ ...ask });
    h.ports[0]!.kill(); // died mid-answer: no `done` ever arrived

    expect(h.ports).toHaveLength(2);
    expect(h.ports[1]!.posted).toEqual([{ ...ask }]);

    h.ports[1]!.kill();
    const replays = h.ports
      .flatMap((p) => p.posted)
      .filter((m) => (m as { t: string }).t === "ask");
    expect(replays).toHaveLength(3); // original + one replay per eviction, never doubled
  });

  it("does not replay an ask that already completed", () => {
    const h = harness();
    h.manager.send({ ...ask });
    h.ports[0]!.emit({ t: "delta", text: "partial" });
    h.ports[0]!.emit({ t: "done", stopReason: "end_turn" });
    h.ports[0]!.kill();

    const asks = h.ports.flatMap((p) => p.posted).filter((m) => (m as { t: string }).t === "ask");
    expect(asks).toHaveLength(1);
  });

  it("does not replay a cancel", () => {
    const h = harness();
    h.manager.send({ t: "cancel" });
    h.ports[0]!.kill();
    const cancels = h.ports
      .flatMap((p) => p.posted)
      .filter((m) => (m as { t: string }).t === "cancel");
    expect(cancels).toHaveLength(1);
  });

  it("stops reconnecting once disposed", () => {
    const h = harness();
    h.manager.send({ ...ask });
    h.ports[0]!.emit({ t: "done", stopReason: "end_turn" });
    const countBefore = h.ports.length;

    h.manager.dispose();
    h.ports[0]!.kill();
    expect(h.ports).toHaveLength(countBefore);
  });
});
