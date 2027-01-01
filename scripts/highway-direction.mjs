/** A divided, directed map line should not be materially closer to the opposing carriageway.
 * Two-way/unknown stretches are excluded; a small distance margin avoids centreline noise. */
export function directionCandidates(rows){
 return rows.filter(r=>r.one===true&&!r.und&&r.d>4&&Number.isFinite(r.oppD)&&r.oppD+2<r.d);
}
