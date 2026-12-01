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
export declare function getSettings(): Promise<Settings>;
export declare function setSettings(patch: Partial<Settings>): Promise<void>;
