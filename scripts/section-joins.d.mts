// Types for scripts/section-joins.mjs, so the tests can call it with checking.
/* eslint-disable @typescript-eslint/no-explicit-any */
export function gapAt(gaps: ReadonlyArray<readonly [number, number]>, chainage: number): number;
export function legRoute(leg: any): any;
export function joinGaps(legs: any[], read?: (leg: any) => any): Record<string, number>;
export function moduleText(gaps: Record<string, number>): string;
