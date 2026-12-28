export function waterSamples(rings: readonly (readonly { readonly x: number; readonly z: number }[])[], step?: number, closed?: boolean): Generator<{ x: number; z: number }>;
