import type {Scene} from '@babylonjs/core/scene';

/**
 * Grass in the car's mirrors. In front of the car it is blades near by and pictures of tufts on cards further off, and the cards step back where the blades
 * stand. A mirror is a few hundred pixels across and shows grass that is already behind: a second drawing of every blade (a quarter of a million triangles
 * a frame on Extreme) can't be told there from the cards. So a mirror leaves the blades out, and its cards stand right up to the road.
 */
export interface MirrorPlace {/** This mesh is no part of what a mirror shows. */notInMirrors?:boolean}

const mirrors=new WeakSet<Scene>();
/** Says that a mirror's picture is being drawn, and when it is done. */
export function drawingMirror(scene:Scene,on:boolean):void{if(on)mirrors.add(scene);else mirrors.delete(scene);}
/** How far off grass is drawn blade by blade in the picture being drawn now, metres: `reachM` in the main one, nowhere in a mirror. */
export const bladesFrom=(scene:Scene,reachM:number):number=>mirrors.has(scene)?0:reachM;
