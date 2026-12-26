// Types for scripts/section-inputs.mjs, so the tests can call it with checking.
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface SectionPaths {
  id: string; dir: string; world: string; routeId: string; routeFile: string; manifestFile: string;
  vegetation: string; scenery: string; roadside: string; stations: string;
  rawDir: string; reportFile: string; assetDir: string; assetPrefix: string;
}
export const ROOT: string;
export function sectionIds(): string[];
export function sectionPaths(id: string): SectionPaths;
export function sectionOfInput(path: string, spec: any): string | null;
export function without(object: any, ...keys: string[]): any;
export function extend(base: any, own: any): any;
export function roadsideConfig(id: string, paths?: SectionPaths): any;
export function vegetationSpec(id: string, paths?: SectionPaths): any;
export function scenerySpec(id: string, paths?: SectionPaths): any;
export function companionFile(world: string): string | null;
export function readCompanions(paths: SectionPaths): any;
