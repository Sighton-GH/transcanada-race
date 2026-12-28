/** Fills missing heights along a road from its neighbours, in place, and returns how many. */
export function repairHeights(points:(number|null)[][]):number;
/** Builds the route again in a copy and throws when a stored file comes out different. */
export function checkLegs(legs:readonly {world:string}[],route:string):void;
