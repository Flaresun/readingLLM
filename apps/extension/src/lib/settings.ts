export interface Settings {
  apiBase: string;
  /** Local-dev bypass. Empty once you are signed in with Google. */
  devToken: string;
  /**
   * Deliberate standing override of the preset's model, e.g. "always Haiku".
   * Empty means "follow whichever preset is selected" — which is the default.
   * Precedence: explicit per-ask model > this override > preset default.
   */
  modelOverride: string;
}

const DEFAULTS: Settings = {
  apiBase: "http://localhost:8787",
  devToken: "",
  modelOverride: "",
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
