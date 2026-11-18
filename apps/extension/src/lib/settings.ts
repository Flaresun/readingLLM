export interface Settings {
  apiBase: string;
  /** M1 swaps this for a Google-OAuth session JWT. */
  devToken: string;
  model: string;
}

const DEFAULTS: Settings = {
  apiBase: "http://localhost:8787",
  devToken: "",
  model: "claude-haiku-4-5",
};

export async function getSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get(
    DEFAULTS as unknown as Record<string, unknown>,
  )) as Partial<Settings>;
  return { ...DEFAULTS, ...stored };
}

export async function setSettings(patch: Partial<Settings>): Promise<void> {
  await chrome.storage.local.set(patch);
}
