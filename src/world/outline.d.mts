type Point={x:number;z:number};
export function outline(ring:readonly Point[]):{ring:readonly Point[];l:number;r:number;t:number;b:number};
export function duplicates(a:ReturnType<typeof outline>,b:ReturnType<typeof outline>):boolean;
export function overlap(a:ReturnType<typeof outline>,b:ReturnType<typeof outline>):number;
export class Footprints{
 constructor(step?:number);
 add(shape:ReturnType<typeof outline>,limit?:number):boolean;
}
