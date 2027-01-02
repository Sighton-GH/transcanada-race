/**
 * The grown trees as plain pictures on a clear ground, for whatever draws woods beyond the forest's reach (FOREST_REACH_M in
 * forest-fill.ts): the same trees near and far, so nothing changes kind where the one ends and the other begins.
 */
import {TREE_SHEET,TREE_TABLE} from '../generated/trees';
import {treeSheetUrl} from './tree-sheets';

export interface Pixels {readonly data:Uint8ClampedArray|Uint8Array;readonly width:number;readonly height:number}
/** The sheet keeps dark leaves brighter than they are (pack_trees.py). */
const DIM=Math.pow(1/TREE_SHEET.gain,1/2.2);
/** Colour and cover of one tree, twice as high as wide, from the two far sheets (either size). `view` is one of its two sides. */
export function treePixels(colour:Pixels,shape:Pixels,model:number,view:0|1=0):Pixels{
 const tile=model*2+view,w=Math.floor(colour.width/TREE_SHEET.farColumns),h=Math.floor(colour.height/TREE_SHEET.farRows),left=tile%TREE_SHEET.farColumns*w,top=Math.floor(tile/TREE_SHEET.farColumns)*h,data=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const from=((top+y)*colour.width+left+x)*4,to=(y*w+x)*4;for(let k=0;k<3;k++)data[to+k]=colour.data[from+k]!*DIM;data[to+3]=shape.data[from+2]!;}
 return {data,width:w,height:h};
}
/** One canvas a species, in the order of FOLIAGE_SPECIES (coastal-foliage.ts), foot at the lower edge. Loads the half-size sheets, which the lighter levels use anyway. */
export async function farTreePictures(count:number):Promise<HTMLCanvasElement[]>{
 const canvas=(w:number,h:number)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const read=async(url:string):Promise<Pixels>=>{const image=new Image();image.src=url;await image.decode();const c=canvas(image.width,image.height),x=c.getContext('2d',{willReadFrequently:true});if(!x)throw new Error('Canvas 2D is required for the tree pictures');x.drawImage(image,0,0);return x.getImageData(0,0,c.width,c.height);};
 const [colourUrl,shapeUrl]=await Promise.all([treeSheetUrl('half-far-colour'),treeSheetUrl('half-far-shape')]);
 const [colour,shape]=await Promise.all([read(colourUrl),read(shapeUrl)]);
 return Array.from({length:Math.min(count,TREE_TABLE.length)},(_,i)=>{const p=treePixels(colour,shape,i),c=canvas(p.width,p.height),x=c.getContext('2d')!,image=x.createImageData(p.width,p.height);image.data.set(p.data);x.putImageData(image,0,0);return c;});
}
