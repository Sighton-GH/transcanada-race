/** The 215 m Single Bench gallery alone has solid downslope concrete panels.
 * US DOT Synthesis Report on the Use and Design of Snow Sheds, §3.5 and §9.
 * The two pinned OSM ways merge into the one gallery in pass-structures.mjs. */
export function closedSnowShed(ids:readonly number[]):boolean {
 return ids.includes(305887745)&&ids.includes(590222034);
}

/** Four eastern Parks Canada roofs have timber slats; the fifth is solid. */
export function slattedSnowShed(ids:readonly number[]):boolean{
 return [296958324,296958334,268517420,296958319].some(id=>ids.includes(id));
}
