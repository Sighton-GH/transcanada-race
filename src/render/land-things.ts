import {wallScars,postBuffers} from "./wall-scars";
import {redrawPosts} from '../world/roadside-damage';
/**
 * Draws what is built on the land beyond the first row (src/world/land-things.ts): every house, shed,
 * pylon, wire, lamp, car and rail of a tile part is one mesh, all with one material. The faces carry
 * their own colour; a material plugin draws windows and doors, lights them at night, keeps wires and
 * poles about a pixel wide in the distance so that they do not shimmer, and draws rails on their ballast.
 */
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import { FADES, LINE_PARTS, type LandThingPart } from '../world/land-things';
import { skyShare } from './land-cards';
import { PLAIN_PANE, roomFunctions, roomGlow } from './facade-rooms';

/** At least this far from the camera a thing that stops a car is drawn, metres. */
const FIRM_SEEN_M = 150;
export const THING_ATTRIBUTES = ['thingColour', 'thingCoords'] as const;
interface ThingState { phase:number; /** 0 by day to 1 after dark. */ night: number; /** Share of the rooms that are lit now, and how strongly. */ rooms: number; glow: number; parkedSnow: number; pixel: number; /** Share of the open sky's light at noon. */ sky: number; /** How far the wires of wooden poles show, and those of tall poles and pylons. */ wiresM: number; tallWiresM: number }

const vertexCode = (wgsl: boolean) => {
  const inn = wgsl ? 'vertexInputs.' : '', out = wgsl ? 'vertexOutputs.' : '', eye = wgsl ? 'scene.vEyePosition.xyz' : 'vEyePosition.xyz', f = wgsl ? 'let ' : 'float ', v3 = wgsl ? 'let ' : 'vec3 ', V3 = wgsl ? 'vec3f' : 'vec3', V4 = wgsl ? 'vec4f' : 'vec4', state = wgsl ? 'uniforms.thingState' : 'thingState', reach = wgsl ? 'uniforms.thingReach' : 'thingReach', change = wgsl ? 'var ' : 'float ';
  // A wire is gone before the first pole that could hold it is: the poles of a part show at least as far (LandThingsMaterial.range).
  return `
{${wgsl ? 'var ' : 'float '}seen=1.;${f}kind=floor(${inn}thingColour.a*255.+.5);if(kind>5.5&&kind<6.5){${v3}toEye=${eye}-worldPos.xyz;${v3}side=normalize(cross(${out}vNormalW,toEye)+${V3}(.00001,0.,0.));
${f}half_=max(${inn}thingCoords.y,length(toEye)*${state}.z);worldPos=${V4}(worldPos.xyz+side*${inn}thingCoords.x*half_,worldPos.w);${out}vNormalW=normalize(toEye*.6/max(length(toEye),.01)+${V3}(0.,.55,0.));seen=clamp(${inn}thingCoords.y/half_*2.4,0.,1.);
${f}fades=${inn}thingCoords.z;if(fades>${FADES.none}.5){${change}ends=${reach}.x;if(fades>${FADES.pole}.5){ends=${reach}.y;}seen*=1.-smoothstep(ends*.7,ends,length(toEye));}}
${out}vThing=${inn}thingCoords;if(kind>5.5&&kind<6.5){${out}vThing.w=seen;}${out}vThingColour=${inn}thingColour;}
`;
};
const fragmentCode = (wgsl: boolean) => {
  const inn = wgsl ? 'fragmentInputs.' : '', f = wgsl ? 'let ' : 'float ', V2 = wgsl ? 'vec2f' : 'vec2', V3 = wgsl ? 'vec3f' : 'vec3', v2 = wgsl ? 'let ' : 'vec2 ', state = wgsl ? 'uniforms.thingState' : 'thingState', snow = wgsl ? 'uniforms.thingSnow' : 'thingSnow', reach = wgsl ? 'uniforms.thingReach' : 'thingReach', dx = wgsl ? 'dpdx' : 'dFdx', dy = wgsl ? 'dpdy' : 'dFdy';
  return `
{thingColour_=${inn}vThingColour.rgb;thingGlow=${V3}(0.);${f}kind=floor(${inn}vThingColour.a*255.+.5);${v2}at=${inn}vThing.xy;${f}blur=max(length(${dx}(at)),length(${dy}(at)));${v2}across_=abs(${dx}(at))+abs(${dy}(at));${f}seed=${inn}vThing.z;${f}high=${inn}vThing.w;
if(kind>.5&&kind<3.5){
${v2}cell=select_(kind<1.5,${V2}(3.4,2.8),select_(kind<2.5,${V2}(6.,4.),${V2}(2.9,3.05)));${v2}size=select_(kind<1.5,${V2}(.42,.42),select_(kind<2.5,${V2}(.34,.3),${V2}(.62,.5)));
${v2}grid=${V2}(at.x+seed*3.,at.y)/cell;${v2}id=floor(grid);${v2}q=abs(fract(grid)-${V2}(.5,.52));${v2}pixel=across_/cell;${v2}soft=pixel+${V2}(.012);
${v2}edge=clamp((size*.5-q)/soft+${V2}(.5),${V2}(0.),${V2}(1.));${f}pick=thingHash(id+${V2}(seed*91.,seed*37.));
${f}gaps=select_(kind<2.5&&kind>1.5,.45,.16);${f}there=step(.5,at.y)*step(at.y+cell.y*.35,high+.4)*step(gaps,pick)*edge.x*edge.y;
${f}far=facadeFarness(pixel);${f}bay=size.x*size.y*(1.-gaps)*step(.5,at.y);${f}pane=mix(there,bay,far);
thingColour_=mix(thingColour_,mix(${V3}(.2,.24,.28),${V3}(.42,.5,.58),fract(pick*7.)),pane*.9);
if(${reach}.w>0.){${f}on=facadeRoomNumber(id.x+8.,id.y+8.,seed*97.+8.);thingGlow=facadeRoomLamp(on)*facadeRoomLight(on,${state}.y)*there;
if(far>0.){thingGlow=mix(thingGlow,facadeFarRooms(grid,pixel,seed*97.,${state}.y)*bay,far);}thingGlow*=${reach}.w;}
thingColour_*=.94+.06*step(.5,fract(at.y*1.6+.2)+blur);
}else if(kind>3.5&&kind<4.5){thingGlow=${V3}(1.6,1.28,.86)*${state}.x;}
else if(kind>4.5&&kind<5.5){${f}bar=smoothstep(.46,.49,abs(fract(at.x/2.4)-.5))*(1.-smoothstep(.2,.9,blur));thingColour_=mix(thingColour_,${V3}(.93),bar*.7);thingGlow=${V3}(.9,.62,.42)*${state}.x*.32*step(.55,seed);}
else if(kind>9.5){
 ${f}cycle=fract(${wgsl?'uniforms.thingReach.z':'thingReach.z'}/max(high,30.)+seed)*high;
 ${f}lit3=12.-step(at.x,cycle)-step(at.x+at.y,cycle);
 ${f}onLens=1.-step(.5,abs(kind-lit3));
 thingGlow=thingColour_*onLens*2.4;thingColour_*=.12+.88*onLens;
}
else if(kind>8.5){thingColour_=mix(thingColour_,${V3}(.84,.87,.91),${snow}*(1.-.4*step(.01,high)*(1.-smoothstep(.1,.7,at.y))));}
else if(kind>7.5){${f}rib=.5+.5*cos(at.x*18.5);${f}clear=1.-smoothstep(.05,.22,blur);${f}panel=thingHash(${V2}(floor(at.x/2.44),seed*7.));${f}streak=thingHash(${V2}(floor(at.x*2.7),seed*31.))*.6+thingHash(${V2}(floor(at.x*9.),seed*13.))*.4*clear+.2*(1.-clear);
${f}foot=1.-clamp(at.y/max(high,1.),0.,1.);thingColour_*=(1.-.3*rib*rib*clear-.1*(1.-clear))*(.9+.16*panel);thingColour_=mix(thingColour_,thingColour_*.55+${V3}(.05,.038,.028),clamp(streak*streak*.75*(.35+.65*foot)+foot*foot*.28,0.,.8));}
else if(kind>6.5){${f}across=abs(at.x);${f}near=1.-smoothstep(.12,.7,blur);
${f}stone=thingHash(floor(at*24.))*.6+thingHash(floor(at*11.))*.4;thingColour_*=mix(1.,.78+.44*stone,1.-smoothstep(.02,.12,blur));
${f}tie=step(across,1.3)*(1.-smoothstep(.24,.3,abs(fract(at.y/.6)-.5)));thingColour_=mix(thingColour_,${V3}(.36,.325,.29),tie*.72*near+.24*step(across,1.3)*(1.-near));
${f}rail=1.-smoothstep(.045,.075+blur*.6,abs(across-.7175));thingColour_=mix(thingColour_,${V3}(.62,.62,.64),clamp(rail,0.,1.)*mix(.35,1.,near));}
}
`;
};
const helpers = (wgsl: boolean) => roomFunctions(wgsl) + (wgsl
  ? 'fn thingHash(p: vec2f)->f32 {var q=fract(vec3f(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}\nvar<private> thingColour_: vec3f;var<private> thingGlow: vec3f;\n'
  : 'float thingHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}\nvec2 select_(bool c,vec2 a,vec2 b){return c?a:b;}float select_(bool c,float a,float b){return c?a:b;}\nvec3 thingColour_;vec3 thingGlow;\n');
/** WGSL has `select(if false, if true, condition)` in place of the helper. */
function toWgsl(code: string): string {
  const swap = (text: string): string => {
    const start = text.indexOf('select_('); if (start < 0) return text;
    const parts: string[] = []; let depth = 0, from = start + 8, i = from;
    for (; i < text.length; i++) { const c = text[i]; if (c === '(') depth++; else if (c === ')') { if (!depth) break; depth--; } else if (c === ',' && !depth) { parts.push(text.slice(from, i)); from = i + 1; } }
    parts.push(text.slice(from, i)); const [when, yes, no] = parts.map(swap) as [string, string, string];
    return `${text.slice(0, start)}select(${no},${yes},${when})${swap(text.slice(i + 1))}`;
  };
  return swap(code);
}

class LandThingPlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly state: ThingState) { super(material, 'LandThings', 180, undefined, true, true); }
  override getClassName(): string { return 'LandThingPlugin'; }
  override isCompatible(shaderLanguage: number): boolean { return shaderLanguage === 0 || shaderLanguage === 1; }
  override getAttributes(attributes: string[]): void { attributes.push(...THING_ATTRIBUTES); }
  override getUniforms() { return { ubo: [{ name: 'thingState', size: 4, type: 'vec4' }, { name: 'thingReach', size: 4, type: 'vec4' }, { name: 'thingSnow', size: 1, type: 'float' }], vertex: 'uniform vec4 thingState;uniform vec4 thingReach;\n', fragment: 'uniform vec4 thingReach;uniform vec4 thingState;\nuniform float thingSnow;\n' }; }
  override bindForSubMesh(uniforms: UniformBuffer): void { uniforms.updateFloat4('thingState', this.state.night, this.state.rooms, this.state.pixel, this.state.sky); uniforms.updateFloat4('thingReach', this.state.wiresM, this.state.tallWiresM, this.state.phase, this.state.glow); uniforms.updateFloat('thingSnow', this.state.parkedSnow); }
  override getCustomCode(shaderType: string, shaderLanguage = 0): { [pointName: string]: string } | null {
    const wgsl = shaderLanguage === 1, varyings = wgsl ? 'varying vThing: vec4f;varying vThingColour: vec4f;\n' : 'varying vec4 vThing;varying vec4 vThingColour;\n';
    if (shaderType === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: (wgsl ? 'attribute thingColour: vec4f;attribute thingCoords: vec4f;\n' : 'attribute vec4 thingColour;attribute vec4 thingCoords;\n') + varyings, CUSTOM_VERTEX_UPDATE_WORLDPOS: vertexCode(wgsl) };
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: varyings + helpers(wgsl), CUSTOM_FRAGMENT_MAIN_BEGIN: wgsl ? toWgsl(fragmentCode(true)) : fragmentCode(false),
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: wgsl ? '\nbaseColor=vec4f(thingColour_,baseColor.a);\n' : '\nbaseColor.rgb=thingColour_;\n',
      // Light from the open sky: without it the sides turned from the sun are nearly black beside the ground's full lighting.
      CUSTOM_FRAGMENT_BEFORE_FOG: wgsl ? '\ncolor=vec4f(color.rgb*.86+thingColour_*vec3f(.32,.31,.29)*uniforms.thingState.w+thingGlow,color.a*select(1.,fragmentInputs.vThing.w,fragmentInputs.vThingColour.a>.0216&&fragmentInputs.vThingColour.a<.0254));\n' : '\ncolor.rgb=color.rgb*.86+thingColour_*vec3(.32,.31,.29)*thingState.w+thingGlow;if(vThingColour.a>.0216&&vThingColour.a<.0254)color.a*=vThing.w;\n',
    };
  }
}

export class LandThingsMaterial {
  readonly material: StandardMaterial;
  /** For wires and thin steel: they are blended by how much of a pixel they fill. */
  private readonly fine: StandardMaterial;
  setClock(seconds:number){this.state.phase=seconds;}
  private readonly state: ThingState = { phase:0, night: 0, rooms: .1, glow: 0, parkedSnow: 0, pixel: .0006, sky: 1, wiresM: 700, tallWiresM: 5000 };
  private smallM = 700;
  private farM = 5000;
  /** Every mesh of the land with its part. */
  private readonly meshes = new Map<Mesh, Pick<LandThingPart, 'small' | 'firm'> & { readonly total: number; readonly terminal: boolean; /** Poles or their wires, one part for the whole tile. */ readonly lines: boolean }>();
  constructor(private readonly scene: Scene) {
    const make = (name: string) => { const material = new StandardMaterial(name, scene); material.diffuseColor = Color3.White(); material.specularColor = new Color3(.05, .05, .05); material.specularPower = 40; material.backFaceCulling = false; material.twoSidedLighting = false; new LandThingPlugin(material, this.state); return material; };
    this.material = make('land-things'); this.fine = make('land-wires'); this.fine.transparencyMode = Material.MATERIAL_ALPHABLEND; this.fine.disableDepthWrite = true;
  }
  /** Sun height (sine of its elevation): windows and lamps come on at dusk. */
  setAmbience(sunY: number, rooms = .52, snow = 0): void { this.state.night = Math.min(1, Math.max(0, (.09 - sunY) / .16)); this.state.rooms = rooms * this.state.night; this.state.glow = roomGlow(this.state.night) * PLAIN_PANE; this.state.parkedSnow = Math.min(1, snow * 2.5); this.state.sky = skyShare(sunY); }
  /**
   * How far the large things show, and the small ones (cars, bales, lamps, poles, fences); 0 for none.
   * What stops a car shows near the camera all the same: of a part that is not drawn otherwise, that alone.
   */
  setDistance(farM: number, smallM: number): void { this.farM = farM; this.smallM = smallM; this.state.wiresM = Math.max(1, smallM); this.state.tallWiresM = Math.max(1, farM); for (const mesh of this.meshes.keys()) this.range(mesh); }
  private range(mesh: Mesh): void {
    // Distances are measured to the middle of a part, so its near things need as much more as it is wide.
    const { small, firm, terminal, lines } = this.meshes.get(mesh)!, reach = terminal ? Math.max(650, this.farM) : small ? this.smallM : this.farM, wide = lines && reach > 0 ? mesh.getBoundingInfo().boundingSphere.radius : 0, near = firm ? mesh.getBoundingInfo().boundingSphere.radius + FIRM_SEEN_M : 0;
    mesh.isVisible = reach > 0 || firm > 0; for (const part of mesh.subMeshes) {
      // A part that draws only some of its triangles needs bounds of its own: without them blended things, wires and thin posts, stop the picture.
      part.indexCount = reach > 0 ? mesh.getTotalIndices() : Math.min(firm,mesh.getTotalIndices()); part.setBoundingInfo(mesh.getBoundingInfo());
    }
    mesh.removeLODLevel(null as unknown as Mesh); mesh.addLODLevel(Math.max(1, reach + wide, near), null);
  }
  mesh(name: string, part: LandThingPart): Mesh {
    const mesh = new Mesh(name, this.scene), engine = this.scene.getEngine();
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.positions, VertexBuffer.PositionKind, { updatable: !!(part.posts || part.wires?.length), size: 3 }));
    const moves=!!(part.posts||part.wires?.length);
    if(moves){
      // Several posts can fall in the same physics tick, with several
      // ticks per frame. Upload the final pose and refit bounds once.
      let queued=false;
      const draw=()=>{
        if(queued)return;
        queued=true;
        this.scene.onBeforeRenderObservable.addOnce(()=>{
          queued=false;
          if(mesh.isDisposed())return;
          const updated=postBuffers(mesh,part);
          mesh.updateVerticesData(VertexBuffer.PositionKind,updated.positions,true);
          mesh.getVertexBuffer(VertexBuffer.NormalKind)?.update(updated.normals);
        });
      };
      redrawPosts.set(part,draw);
      mesh.onDisposeObservable.addOnce(()=>{if(redrawPosts.get(part)===draw)redrawPosts.delete(part);});
    }
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.normals, VertexBuffer.NormalKind, { updatable: moves, size: 4, type: VertexBuffer.BYTE, normalized: true }));
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.colours, 'thingColour', { updatable: false, size: 4, type: VertexBuffer.UNSIGNED_BYTE, normalized: true }));
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.coords, 'thingCoords', { updatable: false, size: 4 }));
    mesh.setIndices(part.indices, part.positions.length / 3);
    wallScars(mesh,part);
    mesh.material = part.fine ? this.fine : this.material; mesh.isPickable = false; mesh.receiveShadows = false; mesh.useVertexColors = false;
    return mesh;
  }
  /** A part of a tile: it shows as far as the graphics level says. */
  tilePart(name: string, part: LandThingPart): Mesh { const mesh = this.mesh(name, part); this.meshes.set(mesh, { small: part.small, firm: part.firm, total: part.indices.length, terminal: part.key.startsWith('terminal'), lines: LINE_PARTS.has(part.key) }); this.range(mesh); mesh.onDisposeObservable.addOnce(() => { this.meshes.delete(mesh); }); return mesh; }
  dispose(): void { this.material.dispose(); this.fine.dispose(); }
}
