// Types for scripts/race-files.mjs, so vite.config.ts and the tests can call it with checking.
import type { Plugin } from 'vite';
import type { RaceFile, RaceIndex } from '../src/race/race-index';
export function raceFolders(): Array<{ servedAt: string; folder: string }>;
export function readRaceIndex(): Promise<RaceIndex>;
export function namedFiles(index: RaceIndex): RaceFile[];
export function shipRace(outDir: string): Promise<number>;
export function raceRoad(): Plugin;
