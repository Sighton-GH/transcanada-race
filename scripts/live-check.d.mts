export interface LiveAsset { path: string; bytes: number; sha256: string }
export interface LiveManifest { sourceSha: string; dirty: boolean; assets: LiveAsset[] }
export const GRACE_MINUTES: number;
export function compareLive(manifest: LiveManifest | null | undefined, mainSha: string, ageMinutes: number): string[];
export function sampleAssets(assets: readonly LiveAsset[], count?: number): LiveAsset[];
