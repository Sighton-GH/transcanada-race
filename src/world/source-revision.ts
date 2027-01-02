/** Optional exact clean source commit in a saved game or recording.
 * This is provenance, not a promise that different commits have different
 * road geometry or that their poses can be migrated without inspection. */
export function validSourceRevision(value: unknown): value is string|undefined {
  return value===undefined||(typeof value==='string'&&/^[0-9a-f]{40}$/.test(value));
}

/** Optional content hash identifying an exact versioned local support model. */
export function validGeometrySupportHash(value:unknown):value is string|undefined{return value===undefined||(typeof value==='string'&&/^[0-9a-f]{64}$/.test(value));}
