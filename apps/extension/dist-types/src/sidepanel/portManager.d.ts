import type { BackgroundMessage, PanelMessage } from "@readingllm/shared";
/**
 * The minimum of `chrome.runtime.Port` we depend on, so this is testable
 * without a browser.
 */
export interface PortLike {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: {
    addListener(cb: (message: unknown) => void): void;
  };
  onDisconnect: {
    addListener(cb: () => void): void;
  };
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
export declare function createPortManager(deps: PortManagerDeps): PortManager;
