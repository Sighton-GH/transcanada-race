/** How much detail the ground beside the road gets: 0 for Minimum to 5 for Extreme. The page sets it, and tells the tile worker. */
let tier=2;
export function setGroundTier(detail:number){tier=Math.max(0,Math.min(5,Math.trunc(detail)));}
export function groundTier(){return tier;}
