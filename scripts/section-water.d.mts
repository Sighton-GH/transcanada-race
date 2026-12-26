// Types for scripts/section-water.mjs, so the tests can call it with checking.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SectionWaterFile } from '../src/world/section-registry';

export const WATER_SCHEMA: string;
export const CELL_M: number;
export const SUB_M: number;
export const LICENCES: readonly string[];
export const SEA: Readonly<Record<string, { name: string; atM: number; highestM: number }>>;
export interface WaterElement { type: string; id: number; tags?: Record<string, string>; geometry?: Array<{ lat: number; lon: number }>; members?: Array<{ type: string; role?: string; geometry?: Array<{ lat: number; lon: number }> }> }
export function waterKind(tags: Record<string, string> | undefined): { flowing: boolean; lake: boolean; bay: boolean } | null;
export function outlinesOf(element: WaterElement, joined?: number[]): Array<Array<{ lat: number; lon: number }>> | null;
export function rowsOf(keys: Iterable<number>): Map<number, Int32Array>;
export function coverage(segments: ArrayLike<number>, rows: Map<number, Int32Array>): Map<number, Float32Array>;
export interface WaterBody { id: string; name?: string; levels: Map<number, number>; standing: boolean; count: number; [key: string]: unknown }
export function shareLevels(bodies: WaterBody[], others: WaterBody[]): number;
export interface WaterStats { areas: number; incomplete: string[]; closed: string[]; offGround: any[]; tiny: number; filled: number; shared: number; dropped: number; lowered: number; highestLoweringM: number; blendedM: number }
export function compileWater(leg: any, elements: WaterElement[], ground?: any, others?: any[], survey?: any): { file: SectionWaterFile; stats: WaterStats; bodies: any[] };
export function uniqueElements(chunks: any[]): WaterElement[];
export function rawChunks(leg: any, lengthM: number): { names: string[]; complete: boolean; read(): any[] };
export function section(leg: any, east: any[]): { missing?: string; file: SectionWaterFile; stats: WaterStats };
export function waterText(file: SectionWaterFile): string;
export function waterFile(world: string): string | null;
export function cellCount(file: SectionWaterFile): number;
