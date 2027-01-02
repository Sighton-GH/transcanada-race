/**
 * The half-size far tree sheets, asked for once. Two parts of the picture want the same two files at the same
 * moment: the forest draws them as textures (look/forest.ts) and the card painter cuts single trees out of them
 * (look/tree-pictures.ts). Asking separately fetched both files twice on every startup, before the immutable
 * cache had anything to serve, so the second ask was a full download and a second decode.
 */
import {TREE_FILES} from '../generated/trees';

/** The sheets more than one part of the picture needs. */
export type SharedTreeSheet='half-far-colour'|'half-far-shape';

const sheets=new Map<SharedTreeSheet,Promise<string>>();

/** A URL for one of the sheets, downloaded once: the bytes are kept as a blob URL, so a second ask costs nothing. */
export function treeSheetUrl(key:SharedTreeSheet):Promise<string>{
 const known=sheets.get(key);
 if(known)return known;
 const url=TREE_FILES[key].url;
 const made=(async()=>{
  const response=await fetch(url,{cache:'force-cache'});
  if(!response.ok)throw new Error(`Tree sheet unavailable (${response.status}): ${key}`);
  const blob=await response.blob();
  // Where a blob URL cannot be made, the plain URL still draws the same picture (it just costs the download twice).
  return typeof URL.createObjectURL==='function'?URL.createObjectURL(blob):url;
 })();
 sheets.set(key,made);
 // A failed download is not remembered: the next ask tries again.
 made.catch(()=>{if(sheets.get(key)===made)sheets.delete(key);});
 return made;
}
