import {trials as pack} from '../../trials/pack-6';
import {trials} from '../../trials/pack-1'
/**
 * How trees are drawn. Two forms share one look:
 *
 * - `far`: the picture of a whole tree on one upright card that turns to the camera, for thousands of trees in one draw;
 * - `near`: a trunk and a hundred or more bent boughs, each carrying the picture of a bough, for the trees by the road.
 *
 * And two of grass: `verge`, pictures of tufts and flowers on cards, and `blade`, blades with a shape of their own near the camera.
 *
 * The trees read a picture of the tree's own colour and one of the way its surface faces, so light falls on a crown as on a
 * round thing, and both take the season's colour, snow and a tree's own shade from numbers on the tree.
 */
import {LEAN} from '../../world/tree-fall';
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import type {Material} from '@babylonjs/core/Materials/material';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import {globals,toGlsl,toWgsl} from './shader-dialect';
import {TREE_SHEET,TREE_TABLE} from '../generated/trees';
import {habitOf,type ForestSpecies} from '../../world/forest-mix';
import {CLOSE_WHOLE} from './close-reach';

/** What all trees are drawn with this frame. */
export interface ForestState {
 previousTime?:number;previousEyeX?:number;previousEyeZ?:number
 farColour:BaseTexture|null;farShape:BaseTexture|null;nearColour:BaseTexture|null;nearShape:BaseTexture|null;vergeColour:BaseTexture|null;vergeShape:BaseTexture|null;
 /** How far grass stands out from the ground, metres. */
 vergeReachM:number;
 /** How far off grass is drawn blade by blade, metres (0: nowhere). */
 bladeReachM:number;
 /** Where the solid trees that only stand near the camera begin to rise from the ground, metres (close-trees.ts). */
 closeReachM:number;
 /** Trees nearer than this are drawn as near models, metres (0: none are). */
 nearReachM:number;
 /** Planted trees farther off than this are not drawn, metres; toward it they rise out of the ground (0: all are drawn). */
 plantedReachM:number;timeS:number;/** Wind, 0..1. */windy:number;
 /** Height of the snow line above sea level, metres; and 1 where snow lies everywhere. */
 snowLineM:number;snowAll:number;/** Straight up at this place, metres across a metre of height: the race's frame leans a few degrees far from its origin. */lean:{x:number;z:number};
 /** The car, scene metres, and how strongly trees between it and an outside camera are faded, 0..1. */
 car:{x:number;y:number;z:number};clear:number;
 /** Whether the picture is drawn with several samples a pixel, which leaves and grass then share by how much they cover. */
 smooth:boolean;
}
export type ForestForm='far'|'near'|'verge'|'blade';
export const FOREST_UNIFORMS=['treeState','treeSnow','treeCar','treeEdge','treePrevious'] as const;
const VARYINGS={trUv:'vec2',trLook:'vec4',trTone:'vec4',trSide:'vec4',trPart:'vec4'} as const;
const ATTRIBUTES:Readonly<Record<ForestForm,Readonly<Record<string,string>>>>={
 // Width, height, picture (1-based, negative: mirrored), and corner (0..3) plus the tree's own number (0..1).
 far:{treeSize:'vec4',treeLook:'vec4',treeTone:'vec4'},
 verge:{treeSpot:'vec4',treeSize:'vec4',treeLook:'vec4',treeTone:'vec4'},
 // Place on the picture, and on each tree: bough picture, own number, height, 1 where it only stands near the camera. `treePart`: leaf or bark, shade, sway, bark kind.
 near:{treeAt:'vec2',treePart:'vec4',treeSpot:'vec4',treeLook:'vec4',treeTone:'vec4'},
 // On each blade: side (-1..1), height up the blade (0..1), its own number and the way it is turned (0..1). On each clump: own number and height, metres; its colour; `treeTone` as above.
 blade:{bladeAt:'vec4',treeSpot:'vec4',treeLook:'vec4',treeTone:'vec4'},
};
const {farColumns,farRows,nearColumns,nearRows}=TREE_SHEET;
/** Bough pictures that are one long bough with fingers, not a cluster of leaves. */
const BOUGHS=[...new Set(TREE_TABLE.filter(t=>['conifer','pine'].includes(habitOf(t.key as ForestSpecies))).map(t=>t.bough))];
/** How much further off than a middling tree a tree of this height is still drawn as a near model: a tall one fills as much of the picture from further away. */
const NEAR_HEIGHT_M=14,NEAR_SHARE=[.4,1.8] as const;
export const nearReachOf=(heightM:number):number=>Math.min(NEAR_SHARE[1],Math.max(NEAR_SHARE[0],heightM/NEAR_HEIGHT_M));
const nearShare=(height:string)=>`clamp(${height}/${NEAR_HEIGHT_M}.,${NEAR_SHARE[0]},${NEAR_SHARE[1]})`;
/** Takes back the brightening of the tree pictures, in display values. */
const DIM=Math.pow(1/TREE_SHEET.gain,1/2.2).toFixed(4);
/** Grass cards: four pictures across and two down (tools/art/ground/pack_ground.py). */
const VERGE_COLUMNS=4,VERGE_ROWS=2;
/** Vertex stage of the far card. `treeTone`: own light, warmth, crowding, height above sea / 4000 m. */
const cardVertex=(columns:number,rows:number,sway:string,reach:string,instanced=false)=>`
{
 ${instanced?'vec3 trFoot=(finalWorld*treeSpot).xyz;float trCorner=positionUpdated.x;float trOwn=fract(treeSize.w+trCorner);':'vec3 trFoot=worldPos.xyz;float trCorner=floor(treeSize.w);float trOwn=fract(treeSize.w);'}
 float trX=-1.;if(trCorner>.5&&trCorner<2.5){trX=1.;}
 float trUp=0.;if(trCorner>1.5){trUp=1.;}
 vec2 trAway=trFoot.xz-eyeToken.xz;float trFar=max(.01,length(trAway));trAway=trAway/trFar;vec3 trRight=vec3(trAway.y,0.,-trAway.x);
 float trMirror=sign(treeSize.z);float trTile=abs(treeSize.z)-1.;${pack.forest==='a'&&!instanced?'trTile=floor(trTile*.5)*2.;':''}float trRow=floor(trTile/${columns}.+.001);float trColumn=trTile-trRow*${columns}.;
 float trSway=(sin(treeState.y*1.3+trOwn*43.)+.5*sin(treeState.y*2.9+trOwn*91.))*${sway}*treeState.z*trUp*treeSize.y;
 ${pack.forest==='now'?'':'trSway=trSway*(1.4+.85*sin(treeState.y*1.7-trFoot.x*.071-trFoot.z*.032));'}
 float trRise=trUp*treeSize.y;
 worldPos=vec4(trFoot+trRight*(trX*.5*treeSize.x+trSway)+vec3(treeSnow.z,1.,treeSnow.w)*trRise,1.);
 outTrUv=vec2((trColumn+trX*trMirror*.5+.5)/${columns}.,(trRow+1.-trUp)/${rows}.);
 outTrLook=treeLook;outTrTone=vec4(treeTone.xy,treeTone.z,clamp((treeTone.w*4000.-treeSnow.x)/300.+.75+(trOwn-.5)*.35+treeSnow.y*9.,0.,1.));
 outTrSide=vec4(trRight.x*trMirror,trRight.z*trMirror,trUp,trFar/${reach});outTrPart=vec4(1.,1.,trOwn,0.);
}
`;
/** Planted trees are all there within this share of the way they are drawn. */
export const PLANTED_WHOLE=.84;
/** Share of a reach over which one tree or tuft comes in: each at a distance of its own, so that few are ever half there, and none grows out of the ground. */
const COMES_IN=.035;
/** 1 up to a share `from` of a reach and nothing at its end, over a short way that lies elsewhere for each tree. */
const within=(reach:string,from:number|string,far='trFar')=>`(1.-smoothstep(${reach}*(${from}+(${1-COMES_IN}-${from})*trOwn),${reach}*(${from}+(${1-COMES_IN}-${from})*trOwn+${COMES_IN}),${far}))`;
/** How much of a tree that only stands near the camera is there, 0..1. */
const THERE=(which:string)=>`float trThere=1.;if(${which}){trThere=${within('treeEdge.z',CLOSE_WHOLE)};}if(treeEdge.w>0.){trThere=trThere*${within('treeEdge.w',PLANTED_WHOLE)};}`;
/** A tree that falls or lies says so in its height (leaningHeight): its picture turns about its own trunk toward the camera, so it is never seen edge on. */
/** A tree that lies rests on its boughs: its trunk is this share of the crown's width off the ground. */
export const LYING_RISE=.2;
const LEANING=`float trTall=treeSize.y;float trLies=0.;vec3 trStem=vec3(treeSnow.z,1.,treeSnow.w);vec3 trWide=trRight;
 if(treeSize.y<0.){
  float trCode=-treeSize.y;float trTilt=floor(trCode/${LEAN.high*LEAN.turn}.);trCode=trCode-trTilt*${LEAN.high*LEAN.turn}.;float trTurned=floor(trCode/${LEAN.high}.);trTall=(trCode-trTurned*${LEAN.high}.)/${LEAN.perMetre}.;
  trTilt=trTilt*${(LEAN.most/LEAN.tilt).toFixed(7)};trTurned=trTurned*${(2*Math.PI/LEAN.turn).toFixed(7)};trLies=sin(trTilt);trFoot.y=trFoot.y+trLies*abs(treeSize.x)*${LYING_RISE};trStem=vec3(sin(trTurned)*sin(trTilt),cos(trTilt),cos(trTurned)*sin(trTilt));
  vec3 trTo=trFoot+trStem*(trTall*.5)-eyeToken.xyz;trWide=normalize(cross(trStem,trTo/max(.1,length(trTo)))+trRight*.01);
 }
 `;
/** A card of less than no width belongs to such a tree. */
export const FAR_VERTEX=cardVertex(farColumns,farRows,'.006',nearShare('trTall')).replace(' float trMirror=',` ${LEANING}float trMirror=`).replace('trUp*treeSize.y;', 'trUp*trTall;').replace('trFoot+trRight*(','trFoot+trWide*(').replace('vec3(treeSnow.z,1.,treeSnow.w)*trRise','trStem*trRise').replace('vec4(trRight.x*trMirror,trRight.z*trMirror','vec4(trWide.x*trMirror,trWide.z*trMirror').replace('vec4(1.,1.,trOwn,0.)','vec4(trThere,1.,trOwn,trLies)').replace('float trRise=trUp*treeSize.y;',`${THERE('treeSize.x<0.')}float trRise=trUp*trTall*step(.001,trThere);`).replace('trX*.5*treeSize.x+trSway','(trX*.5*abs(treeSize.x)+trSway)*step(.001,trThere)'),
 /** Each tuft comes in at a distance of its own, at its full height: one that rose out of the ground was seen to grow. Deep snow buries the grass; near the snow line the taller tufts still stand out of it. A buried tuft shrinks to a point: a flat one still left specks on the snow. */
 VERGE_VERTEX=cardVertex(VERGE_COLUMNS,VERGE_ROWS,'.12','1.',true).replace('vec3 trRight=vec3(trAway.y,0.,-trAway.x);','vec3 trRight=vec3(trAway.y,0.,-trAway.x);if(treeTone.z>1.5){trRight=vec3(cos(treeTone.z),0.,sin(treeTone.z));}')
 .replace('vec4(treeTone.xy,treeTone.z,','vec4(treeTone.xy,min(treeTone.z,.55),').replace('outTrPart=vec4(1.,1.,trOwn,0.);','outTrPart=vec4(trThere,1.,trOwn,1.-step(2.5,trTile));')
 .replace('trRise=trUp*treeSize.y;',`trThere=step(outTrTone.w*1.01,trOwn)*${within('treeState.w',.6)};if(trTile<2.5){trThere=trThere*smoothstep(treeEdge.y*.3+trOwn*treeEdge.y*.35,treeEdge.y*.45+trOwn*treeEdge.y*.35+.01,trFar);}float trStands=step(.001,trThere);float trRise=trUp*treeSize.y*(1.-.3*outTrTone.w)*trStands;trX=trX*trStands;trSway=trSway*trStands;`).replace(/( float trThere=[^\n]*\n worldPos=[^\n]*\n)([\s\S]*?)( outTrLook=[^\n]*\n)/,'$3$1$2');
export const NEAR_VERTEX=`
{
 vec3 trFoot=finalWorld[3].xyz;vec2 trAway=trFoot.xz-eyeToken.xz;float trFar=max(.01,length(trAway));trAway=trAway/trFar;
 float trOwn=treeSpot.y;${THERE('treeSpot.w>.5')}worldPos=vec4(trFoot+(worldPos.xyz-trFoot)*step(.001,trThere),1.);
float trRow=floor(treeSpot.x/${nearColumns}.+.001);float trColumn=treeSpot.x-trRow*${nearColumns}.;
 float trWave=treeState.y*1.3+trOwn*43.;float trLift=max(0.,worldPos.y-trFoot.y);
 float trBend=(sin(trWave)+.5*sin(treeState.y*2.9+trOwn*91.))*.006*treeState.z*trLift;
 ${pack.forest==='now'?'':'trBend=trBend*(1.4+.85*sin(treeState.y*1.7-trFoot.x*.071-trFoot.z*.032));'}
 float trFlutter=sin(treeState.y*3.7+worldPos.x*1.7+worldPos.z*1.3)*sin(treeState.y*1.9+worldPos.y*2.1)*.09*treeState.z*treePart.z;
 worldPos=vec4(worldPos.xyz+vec3(trAway.y*trBend+trFlutter*.6,trFlutter,-trAway.x*trBend+trFlutter*.4)+vec3(treeSnow.z,0.,treeSnow.w)*trLift,1.);
 outTrUv=vec2((trColumn+treeAt.x)/${nearColumns}.,(trRow+treeAt.y)/${nearRows}.);
 if(treePart.x<.5){outTrUv=treeAt;}
 outTrLook=treeLook;outTrTone=vec4(treeTone.xy,treeTone.z,clamp((treeTone.w*4000.-treeSnow.x)/300.+.75+(trOwn-.5)*.35+treeSnow.y*9.,0.,1.));
 // Measure crown height along the actual trunk, also after it tips.
 // Otherwise every branch of a fallen tree takes on the shade of its roots.
 vec3 trAxis=normalize(finalWorld[1].xyz);
 float trAlong=dot(worldPos.xyz-trFoot,trAxis);
 float trHigh=clamp(trAlong/treeSpot.z,0.,1.);
 // How far out in its crown this part stands: 1 at the outside, as the picture of the whole tree has it (pack_trees.py).
 vec2 trOutward=(worldPos.xz-trFoot.xz-trAxis.xz*trAlong-vec2(treeSnow.z,treeSnow.w)*trLift)/(treeSpot.z*.17*max(.1,1.-trHigh));
 outTrSide=vec4(trOutward,trHigh,trFar/${nearShare('treeSpot.z')});outTrPart=vec4(treePart.x+trThere*.4,treePart.y,trOwn,treePart.w*255.);
 // Of a leafy part the last number says whether it is a bough with fingers.
 if(treePart.x>.5){float trBough=0.;${BOUGHS.map(t=>`if(abs(treeSpot.x-${t}.)<.4){trBough=1.;}`).join('')}outTrPart.w=trBough+.4*(1.-abs(trAxis.y));}
}
`;
/** Half the width of a blade of grass at its foot, metres; and the share of the blades that stand as far off as they are drawn. */
const BLADE_HALF_M=.0042,BLADES_FAR=.3;
const smooth=(a:number,b:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
/** Share of the clumps still standing at `share` of their reach: they go in the order of their own number, so a list in that order can be cut short. */
export const bladesAt=(share:number):number=>share>=1?0:Math.min(1,.12+1-(1-BLADES_FAR)*smooth(.08,.7,share));
/**
 * A blade stands where it grew and is seen from all sides. Further off fewer clumps are drawn, their blades wider, so that the grass stays as thick
 * and no blade is thinner than a pixel. A blade that comes in does so by its width, from nothing, at its full height: none is seen to grow.
 */
export const BLADE_VERTEX=`
{
 vec3 trFoot=finalWorld[3].xyz;vec2 trAway=worldPos.xz-eyeToken.xz;float trFar=length(vec3(trAway.x,worldPos.y-eyeToken.y,trAway.y));float trReach=max(1.,treeEdge.y);
 float trOwn=fract(treeSpot.x+bladeAt.z*7.31);float trShare=clamp(trFar/trReach,0.,1.);float trKeep=mix(1.,${BLADES_FAR},smoothstep(.08,.7,trShare));
 float trSnowed=clamp((treeTone.w*4000.-treeSnow.x)/300.+.75+(trOwn-.5)*.35+treeSnow.y*9.,0.,1.);
 float trComes=smoothstep(treeSpot.x-.12,treeSpot.x,trKeep)*(1.-smoothstep(.82+.1*trOwn,1.,trShare));
 float trStand=(1.-.45*trSnowed)*step(trSnowed*1.01,trOwn)*step(.01,trComes);
 float trTurn=bladeAt.w*6.2832-treeSpot.z;vec3 trAcross=vec3(cos(trTurn),0.,sin(trTurn));
 float trLift=(worldPos.y-trFoot.y)*trStand*(.78+.22*fract(bladeAt.z*29.7+treeSpot.x));float trGust=sin(treeState.y*1.6+trFoot.x*.35+trFoot.z*.22)+.6*sin(treeState.y*3.3+trFoot.x*.9-trFoot.z*.7+trOwn*6.);
 // It hangs over outward, more toward the tip, and the wind goes through all of them alike.
 float trBow=bladeAt.y*trLift*(.18+.6*fract(trOwn*13.7));float trBend=trGust*.16*treeState.z*bladeAt.y*trLift;
 float trWide=${BLADE_HALF_M}*(1.+trFar*.22)*(1.-bladeAt.y*.3)*trComes*step(.01,trStand);
 worldPos=vec4(vec3(worldPos.x,trFoot.y+trLift,worldPos.z)+trAcross*(bladeAt.x*trWide)+vec3(trAcross.z,-.3,-trAcross.x)*trBow+vec3(treeSnow.z*trLift+trBend,-abs(trBend)*.25,treeSnow.w*trLift+trBend*.6),1.);
 outTrUv=vec2(bladeAt.x,bladeAt.y);outTrLook=treeLook;outTrTone=vec4(treeTone.xy,treeTone.z,trSnowed);
 outTrSide=vec4(-trAcross.z,trAcross.x,bladeAt.y,trShare);outTrPart=vec4(1.,1.,trOwn,0.);
}
`;
/**
 * Where a tree changes from its near model to its picture, in shares of the reach of the near models: each at a distance of its own number, over a short
 * way. The model goes only once the picture is all there, so a tree farther off than `CHANGE_ENDS` of the reach needs no model, and one nearer has to have it.
 */
export const CHANGE={from:.82,spread:.08,over:.04} as const,CHANGE_ENDS=CHANGE.from+CHANGE.spread+2*CHANGE.over;
/** Drops what is not drawn: the other form of the tree near the change-over, and trees between an outside camera and the car. */
const CULL=(form:ForestForm)=>`
 float trDither=fract(52.9829189*fract(dot(pixelToken,vec2(.06711056,.00583715))));
 // The picture comes in before the model goes, so that neither is ever half there against the sky; each tree changes at a distance of its own, quickly, so few are ever between the two.
 float trTurn=treeState.x*(${CHANGE.from}+${CHANGE.spread}*trPart.z${form==='near'?`+${CHANGE.over}`:''});float trShare=smoothstep(trTurn,trTurn+max(.01,treeState.x*${CHANGE.over}),trSide.w);
 ${form==='far'?'if(treeState.x>1.&&trDither>=trShare){discard;}':form==='near'?'if(trDither<trShare){discard;}':''}
 if(treeCar.w>0.){
  vec3 trTo=treeCar.xyz-slEyeAt;float trReach=max(.1,dot(trTo,trTo));float trAlong=dot(slAt-slEyeAt,trTo)/trReach;
  if(trAlong<.93){float trOff=length(slAt-slEyeAt-trTo*clamp(trAlong,0.,1.));if(trDither<treeCar.w*(1.-smoothstep(1.3,3.4,trOff))){discard;}}
 }
`;
/** Lets a tree or tuft come in over the ground behind it: by the share of a pixel's samples where there are several, dot by dot where there is one. */
const COME_IN=(there:string)=>`
 float trArrived=${there};
 if(trArrived<.999){if(treeEdge.x>.5){trEdge=trEdge*clamp(trArrived+(trDither-.5)*.25,0.,1.);if(trEdge<.1){discard;}}else{if(trDither>=trArrived){discard;}}}
`;
/** Cuts the leaves out of their card. With several samples a pixel the edge is as soft as a pixel is wide, not a stair. */
const EDGE=(grow:string,cut:string,when='')=>`float trCover=trShapeAt.z*(1.+trLevel*${grow});float trSoft=max(.02,abs(dFdx(trCover))+abs(dFdy(trCover)));trEdge=1.;
 ${when?`if(${when}){`:''}if(treeEdge.x>.5){trEdge=clamp((trCover-${cut})/trSoft+.5,0.,1.);if(trEdge<.1){discard;}}else{if(trCover<${cut}){discard;}}${when?'}':''}`;
/** Season colour, own shade, crowding and snow, from \`trPaint\` (display colour), \`trLeafy\` and \`trShape\`. */
const dress=(snow='')=>`
 float trLight=dot(trPaint,vec3(.27,.6,.13));
 float trGreen=smoothstep(-.02,.05,trPaint.y-max(trPaint.x*.93,trPaint.z))*trLeafy;
 trPaint=mix(trPaint,trLook.xyz*(trLight*2.35),trLook.w*trGreen);
 float trWarm=(trTone.y-.5)*.34;trPaint=trPaint*vec3(1.+trWarm,1.,1.-trWarm)*(trTone.x*2.);
 trPaint=trPaint*mix(1.,.5+.5*smoothstep(0.,.7,trSide.z),trTone.z)*1.12;
 float trSnow=trTone.w*clamp((trShape.y*.95+trLight*1.6-.22)*1.9,0.,1.)*(.5+.5*smoothstep(-.02,.22,trShape.y))*mix(.18,.86,trLeafy)*(.72+.28*(1.-smoothstep(.75,1.,trSide.z)));
 ${snow}
 trPaint=mix(trPaint,vec3(.9,.925,.96)*(.72+.5*trLight),trSnow);
`;
export const FAR_FRAGMENT=`
{
${CULL('far')}
 vec4 trShapeAt=tex2(treeShape,trUv);vec3 trPaint=tex2(treeColour,trUv).xyz*${DIM};
 float trBare=step(${TREE_SHEET.species*2-.5},floor(trUv.x*${farColumns}.)+${farColumns}.*floor(trUv.y*${farRows}.));
 ${pack.forest==='a'?`
 vec2 trNext=trUv+vec2(1./${farColumns}.,0.);
 float trTurn6=smoothstep(.27,.79,abs(trSide.y));
 vec4 trAlt=tex2(treeShape,trNext);
 trShapeAt=mix(trShapeAt,trAlt,trTurn6);
 trPaint=mix(trPaint,tex2(treeColour,trNext).xyz*${DIM},trTurn6);
 vec2 trShift=vec2(trShapeAt.x-.5,trShapeAt.y-.5)*.032/vec2(${farColumns}.,${farRows}.);
 trPaint=mix(trPaint,mix(tex2(treeColour,trUv+trShift).xyz,tex2(treeColour,trNext+trShift).xyz,trTurn6)*${DIM},.48)*(.7+.42*trShapeAt.w);
 `:''}
 // Trunks stand in the shade of their own crown, all but the white ones.
 float trBrown=smoothstep(.12,.34,(trPaint.x-trPaint.z)/max(.01,trPaint.x))*smoothstep(.0,.05,trPaint.x-trPaint.y);
 // Grey and beige bark too: it was twice as pale as on the model that takes its place.
 float trWood=1.-smoothstep(.006,.055,trPaint.y-max(trPaint.x*.93,trPaint.z));trPaint=trPaint*(1.-max(.52*trBrown,.56*trWood*step(trBare,.5)));
 vec2 trTexel=trUv*vec2(textureToken);float trLevel=max(0.,.5*log2(max(dot(dFdx(trTexel),dFdx(trTexel)),dot(dFdy(trTexel),dFdy(trTexel)))));
 // The next picture on the sheet starts right above this one: from afar its feet would float over the tree tops as dashes.
 // How high on the card is asked of the card itself: at its very edge the place on the sheet already falls in the next picture.
 vec2 trTile=fract(trUv*vec2(${farColumns}.,${farRows}.));vec2 trRim=vec2(1.5/${TREE_SHEET.farTile[0]}.,1.5/${TREE_SHEET.farTile[1]}.)*pow(2.,trLevel);
 trShapeAt=vec4(trShapeAt.xy,trShapeAt.z*step(trRim.y,1.-trSide.z)*step(trRim.x,trTile.x)*step(trRim.x,1.-trTile.x),trShapeAt.w);
 // A bare crown is fine twigs with sky between them: from afar it thins to a haze and never closes to a solid shape, as leaves do.
 ${EDGE('.28','.42','trBare<.5')}
 if(trBare>.5){float trTwigs=min(1.,trShapeAt.z*mix(.98,.76,clamp(trLevel*.5,0.,1.)));if(treeEdge.x>.5){trEdge=clamp((trTwigs-.5)*1.15+.5+(trDither-.5)*.12,0.,1.);if(trEdge<.13){discard;}}else{if(trTwigs<=.5+(trDither-.5)*.62){discard;}}
  // Winter bark is greyer than the wood the pictures were grown with.
  trPaint=mix(trPaint,dot(trPaint,vec3(.3,.6,.1))*vec3(1.02,.98,.94),.86)*.95;}
${COME_IN('trPart.x')}
 vec3 trShape=vec3(trShapeAt.xy*2.-1.,0.);trShape=vec3(trShape.xy,sqrt(max(.04,1.-dot(trShape.xy,trShape.xy))));float trLeafy=1.;
${dress(`// It lies on the boughs, not down the upright stem.
 trSnow=smoothstep(.05,.56,trSnow*mix(max(trBare,.08),1.,trGreen)*(1.-.5*(1.-smoothstep(.01,.045,abs(trTile.x-.5)))*smoothstep(.4,.7,trSide.z)))*.9;`)}
 vec3 trBack=vec3(-trSide.y,0.,trSide.x);
 if(dot(trBack,slEyeAt-slAt)<0.){trBack=-trBack;}
 normalW=normalize(vec3(trSide.x,0.,trSide.y)*trShape.x+vec3(0.,1.,0.)*trShape.y+trBack*trShape.z);
 // Light the exposed side of a fallen crown from above.
 normalW=normalize(normalW+vec3(0.,1.6,0.)*trPart.w);
 slLeaf=.6;baseColor=vec4(trPaint,1.);diffuseColor=vec3(1.);
}
`;
/**
 * Grass is lit much as the ground it stands on, or it would stand out as cards. `treeTone.z` over 1.5 is the way a card stands that does not turn to the
 * eye, and `trPart.w` is 1 on a tuft of grass, which takes the colour of the blades and the land (verge.ts) and no longer that of its picture.
 */
export const VERGE_FRAGMENT=`
{
${CULL('verge')}
 vec4 trShapeAt=tex2(treeShape,trUv);vec3 trPaint=tex2(treeColour,trUv).xyz;trPaint=trPaint*(1.-.38*smoothstep(.3,.85,dot(trPaint,vec3(.3,.6,.1))));trPaint=mix(trPaint,dot(trPaint,vec3(.3,.6,.1))*vec3(1.12,.98,.76),trTone.w*.9);trShapeAt=vec4(trShapeAt.xy,trShapeAt.z*step(.012,1.-trSide.z),trShapeAt.w);
 vec2 trTexel=trUv*vec2(textureToken);float trLevel=max(0.,.5*log2(max(dot(dFdx(trTexel),dFdx(trTexel)),dot(dFdy(trTexel),dFdy(trTexel)))));
 // From some way off the picture's thin blades run together into one round, solid shape: single stems are drawn on it instead, light and dark, with gaps toward the top.
 float trStem=slNoise(vec2(trUv.x*150.+trPart.z*37.,trSide.z*2.3+trPart.z*9.));float trBroad=clamp(trLevel*.6,0.,1.)*trPart.w;
 trShapeAt=vec4(trShapeAt.xy,trShapeAt.z*mix(1.,.3+1.25*trStem,trBroad*smoothstep(.08,.55,trSide.z)),trShapeAt.w);
 ${EDGE('.3','.34')}
${COME_IN('trPart.x')}
 vec3 trShape=vec3(trShapeAt.xy*2.-1.,1.);float trLeafy=1.;
 trPaint=mix(trPaint,trLook.xyz*(.3+.62*dot(trPaint,vec3(.27,.6,.13))),trLook.w*trPart.w)*mix(1.,.7+.6*trStem,trBroad);
 // Seed heads of dock and dead stalks are rust and grey-brown in the light, not black.
 float trRust=smoothstep(.015,.07,trPaint.x-trPaint.y)*step(trPaint.z,trPaint.y)*(1.-trPart.w);trPaint=mix(trPaint,dot(trPaint,vec3(.3,.6,.1))*vec3(1.1,.96,.76)+vec3(.05,.045,.035),trRust);
${dress()}
 vec3 trBack=normalize(vec3(slEyeAt.x-slAt.x,0.,slEyeAt.z-slAt.z)+vec3(.0001));
 normalW=normalize(vec3(0.,1.3,0.)+trBack*.35+vec3(trSide.x,0.,trSide.y)*trShape.x*.6);
 slLeaf=.45;baseColor=vec4(trPaint,1.);diffuseColor=vec3(1.);
}
`;
/** Dark at the foot, where the other blades take the light, and pale at the tip; far off the same mean light as the cards behind. */
export const BLADE_FRAGMENT=`
{
${CULL('blade')}
 float trUp=trUv.y;float trLeafy=1.;vec3 trShape=vec3(0.,trUp,1.);
 vec3 trPaint=trLook.xyz*mix(.42+.2*trSide.w,1.12,smoothstep(0.,.7,trUp))*(.72+.34*trPart.z);
 trPaint=mix(trPaint,dot(trPaint,vec3(.3,.6,.1))*vec3(1.24,1.08,.72),clamp(trLook.w*(.3+trUp)+step(.93,trPart.z)*.5,0.,.95));
 trPaint=trPaint*(1.-.16*(1.-smoothstep(0.,.35,abs(trUv.x))));
 float trWarm=(trTone.y-.5)*.34;trPaint=trPaint*vec3(1.+trWarm,1.,1.-trWarm)*(trTone.x*2.);
 trPaint=mix(trPaint,vec3(.8,.83,.87),trTone.w*smoothstep(.35,1.,trUp)*.75);
 vec3 trFace=vec3(trSide.x,0.,trSide.y);if(dot(trFace,slEyeAt-slAt)<0.){trFace=-trFace;}
 normalW=normalize(vec3(0.,1.05,0.)+trFace*.6*(1.-.6*trSide.w));
 slLeaf=.45;baseColor=vec4(trPaint,1.);diffuseColor=vec3(1.);trEdge=1.;
}
`;
/** Bark by kind: grey-brown and furrowed, orange plates, dark furrows, smooth grey, white with dark marks. */
const BARK_LOOK=`
vec3 trBark(vec2 at,float kind,float own){
 vec2 p=vec2(at.x*22.,at.y*30.);float furrow=slNoise(vec2(p.x,p.y*1.6+own*50.));float fine=slNoise(vec2(p.x*3.1,p.y*7.+own*20.));float broad=slNoise(vec2(at.x*5.,at.y*21.+own*70.));
 float groove=smoothstep(.3,.62,furrow*.75+fine*.25);vec3 c=mix(vec3(.17,.14,.115),vec3(.43,.36,.3),groove)*(.8+.4*broad);
 if(kind>.5&&kind<1.5){float plate=smoothstep(.26,.4,furrow*.7+broad*.3);c=mix(vec3(.16,.11,.085),mix(vec3(.62,.4,.27),vec3(.72,.53,.38),fine),plate);}
 if(kind>1.5&&kind<2.5){c=mix(vec3(.16,.15,.13),vec3(.47,.44,.38),groove)*(.8+.4*broad);}
 if(kind>2.5&&kind<3.5){c=mix(vec3(.4,.39,.36),vec3(.62,.61,.57),broad)*(.86+.2*fine);}
 if(kind>3.5){float mark=smoothstep(.7,.78,slNoise(vec2(at.x*6.,at.y*120.+own*90.)))*.8+smoothstep(.72,.82,slNoise(vec2(at.x*4.,at.y*24.)))*.5;c=mix(vec3(.74,.73,.68)*(.88+.16*fine),vec3(.16,.15,.13),clamp(mark,0.,1.));}
 return c;
}
`;
/** Share of the reach of the near models over which they take on the look of the far picture, so that nothing changes where the one gives way to the other. */
export const AS_PICTURE=[.3,CHANGE.from] as const;
export const NEAR_FRAGMENT=`
{
${CULL('near')}
 float trAsPicture=smoothstep(${AS_PICTURE[0]},${AS_PICTURE[1]},trSide.w/max(1.,treeState.x));
 vec4 trShapeAt=tex2(treeShape,trUv);vec3 trPaint=tex2(treeColour,trUv).xyz*${DIM};
 vec2 trTexel=trUv*vec2(textureToken);float trLevel=max(0.,.5*log2(max(dot(dFdx(trTexel),dFdx(trTexel)),dot(dFdy(trTexel),dFdy(trTexel)))));
 float trLeafy=step(.7,trPart.x);vec3 trFlat=normalize(cross(dFdx(slAt),dFdy(slAt))+vec3(0.,.0000001,0.));if(dot(trFlat,slEyeAt-slAt)<0.){trFlat=-trFlat;}float trTop=smoothstep(-.08,.28,trFlat.y);
 ${EDGE('.3','.4','trLeafy>.5')}
${COME_IN('min(1.,(trPart.x-trLeafy)*2.5)')}
 vec3 trShape=vec3(trShapeAt.xy*2.-1.,1.);
 // Snow lies on the side of a bough that looks up, in clumps along its fingers; from below one sees the dark side of it.
 float trRidge=trShape.y;trPaint=trPaint*mix(1.,.72+.28*trTop,trLeafy);trShape.y=mix(-.35,.35+.75*slNoise(trUv*vec2(150.,76.)+vec2(trPart.z*17.)),trTop);
 if(trLeafy<.5){trPaint=trBark(trUv,floor(trPart.w+.5),trPart.z);if(trPart.w<3.4){trPaint=trPaint*mix(.78,.4,smoothstep(.1,.42,trSide.z));}trShape=vec3(0.,normalW.y,1.);}
 ${pack.forest==='now'?'':'if(trLeafy<.5){trPaint=mix(trPaint,vec3(.18,.245,.086),.72*(1.-smoothstep(.0,.23,trSide.z))*smoothstep(.22,.63,slNoise(slAt.xz*4.)));}'}
 trPaint=trPaint*mix(.42+.58*trPart.y,.61+.44*trPart.y,trAsPicture*trLeafy);
 // A bough is a row of fingers: light on their backs, dark between them and near the stem, where the bough above covers it.
 float trBough=trLeafy*step(.5,trPart.w);float trRib=smoothstep(.42,.9,tex2Lod(treeShape,trUv,3.4).z);float trOut=fract(trUv.x*${nearColumns}.);
 trPaint=trPaint*mix(1.,mix((.58+.7*trRib)*mix(.62,1.22,smoothstep(.08,.8,trOut)),.96,trAsPicture*.6),trBough);
${dress(`float trPile=trRib*.6+trOut*.2+.3*slNoise(trUv*vec2(58.,30.)+vec2(trPart.z*17.));float trLies=smoothstep(1.05-trTone.w*.86,1.6-trTone.w*.86,trPile+trLight*.5);trSnow=mix(trSnow,mix(trLies,.9*smoothstep(.1,.8,trTone.w),clamp(.2+trLevel*.2,0.,.65))*(.32+.6*trTop),trBough);`)}
 vec2 trThere=normalize(slAt.xz-slEyeAt.xz+vec2(.0001,0.));
 if(trLeafy>.5){
  normalW=normalize(normalW+vec3(trThere.y,0.,-trThere.x)*(trShape.x*.4)+vec3(0.,trRidge*.25,0.));slLeaf=.6;
  // Give the two sides of a spray different slopes. Ease back to the atlas normal at range.
  float trFold=trBough*(1.-trAsPicture)*(.18+.19*trRib);
  normalW=normalize(normalW+vec3(trSide.x,trRidge,trSide.y)*trFold*(2.*trOut-1.));
  // Toward the change-over the model is lit as the picture that takes its place there: as one round crown, not bough by bough.
  if(trAsPicture>0.){float trFront=max(.15,dot(trSide.xy,-trThere)+.25);vec2 trAcross=trSide.xy-trThere*dot(trSide.xy,trThere);
   vec3 trCrown=normalize(vec3(trAcross.x-trThere.x*trFront,trSide.z*.9-.23,trAcross.y-trThere.y*trFront));normalW=normalize(mix(normalW,normalize(trCrown+normalW*.55),trAsPicture));}
  // Fractional part of the bough flag carries the lean without another varying.
  float trLean=clamp((trPart.w-trBough)*2.5,0.,1.);
  normalW=normalize(normalW+vec3(0.,1.6,0.)*trLean);
  trPaint=trPaint*(1.+.35*trLean);
 }
 ${pack.forest==='d'?`
 if(trPart.w>254.){
  trPaint=mix(vec3(.093,.17,.047),vec3(.36,.52,.15),trUv.x)*(.71+.37*trPart.z);
  trPaint=mix(trPaint,vec3(.73,.79,.83),trTone.w*trTop);
  normalW=normalize(trFlat+vec3(0.,.28,0.));slLeaf=.48;
 }
 `:''}
 baseColor=vec4(trPaint,1.);diffuseColor=vec3(1.);
}
`;
const PREFIX='Forest-';
export class ForestPlugin extends MaterialPluginBase {
 constructor(material:Material,form:ForestForm,private readonly state:ForestState,private readonly planted=false){super(material,PREFIX+form,95,undefined,true,true);}
 private get form():ForestForm{return this.name.slice(PREFIX.length) as ForestForm;}
 override getClassName():string{return this.name;}
 override isCompatible(language:number):boolean{return language===0||language===1;}
 override getAttributes(attributes:string[]):void{attributes.push(...Object.keys(ATTRIBUTES[this.form]));}
 override getSamplers(samplers:string[]):void{if(this.form!=='blade')samplers.push('treeColour','treeShape');}
 private get sheets():readonly (BaseTexture|null)[]{const s=this.state;return this.form==='blade'?[]:this.form==='far'?[s.farColour,s.farShape] as const:this.form==='near'?[s.nearColour,s.nearShape] as const:[s.vergeColour,s.vergeShape] as const;}
 override getActiveTextures(textures:BaseTexture[]):void{for(const t of this.sheets)if(t)textures.push(t);}
 override isReadyForSubMesh():boolean{return this.sheets.every(t=>!!t?.isReady());}
 override getUniforms(){const text=FOREST_UNIFORMS.map(n=>`uniform vec4 ${n};`).join('\n')+'\n';return {ubo:FOREST_UNIFORMS.map(name=>({name,size:4,type:'vec4'})),vertex:text,fragment:text};}
 override bindForSubMesh(u:UniformBuffer):void{
  const s=this.state,[colour,shape]=this.sheets;u.updateFloat4('treeState',s.nearReachM,s.timeS%3600,s.windy,s.vergeReachM);u.updateFloat4('treeSnow',Math.max(-1e4,s.snowLineM),s.snowAll,s.lean.x,s.lean.z);u.updateFloat4('treeCar',s.car.x,s.car.y,s.car.z,s.clear);u.updateFloat4('treeEdge',s.smooth?1:0,s.bladeReachM,Math.max(1,s.closeReachM),this.planted?s.plantedReachM:0);
  if(trials.sharp==='a')u.updateFloat4('treePrevious',s.previousEyeX??0,s.previousTime??0,s.previousEyeZ??0,0)
  if(colour)u.setTexture('treeColour',colour);if(shape)u.setTexture('treeShape',shape);
 }
 override getCustomCode(shaderType:string,language=0):{[pointName:string]:string}|null{
  const {form}=this,wgsl=language===1,types:Record<string,string>={vec2:'vec2f',vec4:'vec4f'},carry=Object.entries(VARYINGS).map(([n,t])=>wgsl?`varying ${n}: ${types[t]};`:`varying ${t} ${n};`).join('\n')+'\n';
  if(shaderType==='vertex'){
   const inputs=ATTRIBUTES[form],source=(form==='far'?FAR_VERTEX:form==='near'?NEAR_VERTEX:form==='blade'?BLADE_VERTEX:VERGE_VERTEX).replaceAll('eyeToken',wgsl?'scene.vEyePosition':'vEyePosition');
   const vertex=(wgsl?toWgsl(source,{uniforms:FOREST_UNIFORMS,attributes:Object.keys(inputs)}):toGlsl(source)).replace(/\boutTr(\w+)/g,wgsl?'vertexOutputs.tr$1':'tr$1')
   // Re-evaluate the same deformation with the preceding time and view.
   // Each generated vertex body is scoped, so the second evaluation replaces every varying.
   const motion=wgsl&&trials.sharp==='a'
   return {CUSTOM_VERTEX_DEFINITIONS:'\n'+carry+Object.entries(inputs).map(([n,t])=>wgsl?`attribute ${n}: ${types[t]};`:`attribute ${t} ${n};`).join('\n')+'\n',
    CUSTOM_VERTEX_UPDATE_WORLDPOS:motion?`
#if defined(PREPASS) && defined(PREPASS_VELOCITY_LINEAR)
let trOriginal=worldPos;
${vertex.replaceAll('uniforms.treeState.y','uniforms.treePrevious.y').replaceAll('scene.vEyePosition.xz','uniforms.treePrevious.xz')}
vertexOutputs.vPreviousPosition=scene.previousViewProjection*worldPos;
worldPos=trOriginal;
#endif
${vertex}
#if defined(PREPASS) && defined(PREPASS_VELOCITY_LINEAR)
vertexOutputs.vCurrentPosition=scene.viewProjection*worldPos;
#endif
`:vertex};
  }
  if(shaderType!=='fragment')return null;
  const write=(s:string)=>(wgsl?toWgsl(s,{uniforms:FOREST_UNIFORMS,varyings:Object.keys(VARYINGS)}):toGlsl(s)).replaceAll('pixelToken',wgsl?'fragmentInputs.position.xy':'gl_FragCoord.xy').replaceAll('textureToken',wgsl?'textureDimensions(treeColour,0)':'textureSize(treeColour,0)');
  return {CUSTOM_FRAGMENT_DEFINITIONS:'\n'+carry+(form==='blade'?'':wgsl?'var treeColourSampler: sampler;\nvar treeColour: texture_2d<f32>;\nvar treeShapeSampler: sampler;\nvar treeShape: texture_2d<f32>;\n':'uniform sampler2D treeColour;\nuniform sampler2D treeShape;\n')+globals({trEdge:'float'},wgsl)+(form==='near'?write(BARK_LOOK):''),
   CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR:wgsl?'\ncolor=vec4f(color.rgb,trEdge);\n':'\ncolor.a=trEdge;\n',
   CUSTOM_FRAGMENT_UPDATE_DIFFUSE:write(form==='far'?FAR_FRAGMENT:form==='near'?NEAR_FRAGMENT:form==='blade'?BLADE_FRAGMENT:VERGE_FRAGMENT)};
 }
}
/** Has the graphics card share a pixel's samples by cover while this material draws, where there are several. */
export function smoothEdges(material:Material,state:ForestState):void{
 const engine=material.getScene().getEngine() as unknown as {setAlphaToCoverage(on:boolean):void};
 material.onBindObservable.add(()=>{if(state.smooth)engine.setAlphaToCoverage(true);});
 material.onUnBindObservable.add(()=>{if(state.smooth)engine.setAlphaToCoverage(false);});
}
