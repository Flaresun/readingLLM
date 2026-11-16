export interface Settings {
    apiBase: string;
    /** M1 swaps this for a Google-OAuth session JWT. */
    devToken: string;
    model: string;
}
export declare function getSettings(): Promise<Settings>;
export declare function setSettings(patch: Partial<Settings>): Promise<void>;
