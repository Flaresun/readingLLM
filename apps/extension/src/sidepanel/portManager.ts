import type { BackgroundMessage, PanelMessage } from "@readingllm/shared";

/**
 * The minimum of `chrome.runtime.Port` we depend on, so this is testable
 * without a browser.
 */
export interface PortLike {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(cb: (message: unknown) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}

export interface PortManagerDeps {
  connect: () => PortLike;
  onEvent: (event: BackgroundMessage) => void;
  /** Fired after a transparent reconnect, so the UI can surface a hint. */
  onReconnect?: () => void;
}

export interface PortManager {
  send(message: PanelMessage): void;
  dispose(): void;
}

/**
 * Keeps a live channel to the service worker.
 *
 * Why this exists: MV3 evicts the worker after ~30 seconds idle, which kills
 * the port with it. Reading a novel quietly for two minutes guarantees it. A
 * panel that connects once on mount is then holding a dead port, and
 * `postMessage` throws "Attempting to use a disconnected port object" — so the
 * next question never reaches the model and the UI hangs with no error.
 */
export function createPortManager(deps: PortManagerDeps): PortManager {
  let port: PortLike | null = null;
  let disposed = false;

  /** The last `ask` that has not yet seen a terminating `done`. */
  let pendingAsk: Extract<PanelMessage, { t: "ask" }> | null = null;

  // TODO(human): keep the channel alive and never lose a question.
  //
  // Goal: `send()` must always reach the worker, even if the port died while
  //   the user was reading. And an `ask` that was in flight when the port died
  //   must be replayed EXACTLY ONCE after reconnecting — the user typed that
  //   question; losing it is the bug we are fixing.
  //
  // Inputs/outputs: implement `send(message)` and `dispose()`, and return them
  //   in the object below. Use `deps.connect()` to obtain a fresh port, forward
  //   every incoming message to `deps.onEvent`, and call `deps.onReconnect?.()`
  //   after a reconnect that was not requested by us.
  //
  // Available to you: the `port`, `disposed`, and `pendingAsk` slots above.
  //
  // Concepts: reconnect-on-demand vs reconnect-on-disconnect (both work — pick
  //   one and be consistent); at-most-once delivery; why `pendingAsk` must be
  //   cleared by the `done` event specifically and not by `delta`.
  //
  // Edge cases: `dispose()` must stop reconnecting for good (a disposed manager
  //   that silently reconnects leaks a port per panel open/close); two
  //   disconnects in a row must not replay the same ask twice; a `cancel`
  //   message should not be replayed; an incoming event that is not a
  //   `BackgroundMessage` shape (defend, or trust the worker? say which and why).
  //
  // Hints available: ask for hint 1 / 2 / 3
  void port;
  void disposed;
  void pendingAsk;

  return {
    send() {
      throw new Error("PortManager.send: not implemented yet (TODO(human) #2)");
    },
    dispose() {
      throw new Error("PortManager.dispose: not implemented yet (TODO(human) #2)");
    },
  };
}
