/** Sampled through-road and opposing-way distances in metres. */
export function directionCandidates<T extends {one?:boolean;und?:boolean;d:number;oppD?:number}>(rows:readonly T[]):T[];
