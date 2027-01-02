import {damageFacade} from "./car-wall-contact";
import {weatherConcrete} from './land-concrete';
import {setGroundTier} from '../world/ground-tier';
import {addWalks} from './people';
import {watchSign} from '../world/roadside-damage';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3,Matrix,Quaternion} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture';
import type {Scene} from '@babylonjs/core/scene';
import type {WorldRoute} from '../world/route';
import type {Vec3} from '../world/geodesy';
import type {TerrainGrid} from '../world/terrain';
import type {QualityProfile} from './quality';
import {buildRoadGeometry} from '../world/road-surface';
import {buildRoadChainageSampler} from '../world/road-chainage';
import {buildGroundGeometry} from '../world/ground-surface';
import {SurfaceSampler} from '../world/surface-sampler';
import {flatSurfaceNormals,groundNormals,THIN_PARTITION,partitionSolidSurface,partitionStreamedSurface,partitionSurface,visualIndices,type RenderPartition} from './mesh-geometry';
import {eastHasExtra} from '../world/lane-survey';
import {carriagewayMarkingLines,featherStrip,markingStrips,mixedMarkingLines,rumbleMarkingLines,rumbleStrip,tileMarkingSamples,tileMarkingSurround,twoWayMarkingLines,type Lay,type MarkingLine} from './road-markings';
import {laidPaint,type PreparedRoadMarkings} from './pavement-paint';
import {paintTexture,rumbleTexture} from './paint-texture';
import {threeValleyRumbleSpans} from '../world/three-valley-rumble';
import {passingZones} from '../world/passing-zones';
import {ROADSIDE_M} from '../world/carriageway';
import {westboundProfile} from '../world/westbound';
import {medianAt,oppositeAt} from '../world/medians';
import {scannedSurface,groundUvMetres} from './surface-materials';
import type {ScannedSurface} from './surface-materials';
import type {TreeSpecies} from '../world/vegetation-spec';
import {VegetationSelection,PLANTED_RESERVE_M,VEGETATION_REFRESH_M,plantedReach} from './vegetation-selection';
import type {VegetationPosition} from './vegetation-selection';
import {FOLIAGE_SPECIES,coastalTreeVariation,coordinateHash,paintFoliageVariant} from './coastal-foliage';
import {farTreePictures} from './look/tree-pictures';
import {NightLights} from './look/night-lights';
import {groundSeason,lookLike,SurfaceArt} from './look/surface-look';
import {dressPlanted,Forest,GroundMix,type ForestGround,type ForestTree} from './look/forest';
import type {EdgeBreak} from './interchange-markings';
import type {InterchangePaint} from '../world/interchanges';
import {localTreeWater,placeTileTrees,treeInstances,vegetationForRoute,type PlacedTree,type TreeInstance} from './roadside-trees';
import {bridgeConcreteSurface,concreteBarrierSurface,galvanisedSignSurface,riverWaterSurfaces,steelRailSurface,thinSteelSurface,weatheringSteelSurface,shedTimberSurface} from './roadside-materials';
import {lightPlainly} from './plain-light';
import {DrawRanges,rangedKind} from './draw-range';
import {FACADE_DETAIL_RANGES_M,FACADE_LAYER_PX,FACADE_LAYER_PX_MINIMUM,facadeMesh,facadeSurface} from './facades';
import type {FacadeMesh} from '../world/facade-mesh';
import {canyonGroundSurfaces} from './canyon-ground';
import {sceneryFor} from '../world/canyon-scenery';
import {COAST_GROUND,groundCoverGroups,HILL,HILL_WIDE} from '../world/ground-cover';
import {HillsideLand} from './hillside';
import {ferrySolids} from '../world/ferry-terminal';
import {hillForestShare} from './hill-forest';
import type {SignFrame,SignPanel} from '../world/road-sign-meshes';
import {carriesRoadSigns} from '../world/road-signs';
import {sectionRouteIds} from '../world/route-sections';
import {hovLineAt} from '../world/hov-lanes';
import {SignAtlas,SIGN_PAGE_SHARE_MINIMUM} from './road-sign-atlas';
import {SnowCover} from './snow-cover';
import {ChristmasLights} from './christmas-lights';
import type {SceneryLook} from './scenery-look';
import {SEA_ABOVE_ELLIPSOID_M} from '../world/land-seasons';
import {farClimate} from '../world/climate';
import {snowCover} from '../world/snow-line';
import {LandGround,LAND_ATTRIBUTE} from './land-ground';
import {LandCards,CARD_LAYER_PX,CARD_LAYER_PX_SMALL} from './land-cards';
import type {LandCardPart} from '../world/land-scatter';
import {LandThingsMaterial} from './land-things';
import {LandTrains} from './land-trains';
import {LandAnimals} from './land-animals';
import {ParkedCars} from './parked-cars';
import {landReach} from './land-reach';
import type {LandThings} from '../world/land-things';
import type {SolidLand} from '../world/solid-land';
import {landCoordinates,type LandPlace} from '../world/land-place';
import {SceneryCasters} from './look/sun-shadows';
import {waterOn} from './look/water';
import {WaterLevels} from './water-levels';
/** Extra visuals that ride on a streamed road tile: interchange ramp paint (see src/world/interchanges.ts), and the highway's own pavement to drape the main-line paint on. */
export interface SurfaceOverlays {paintSurface?:SurfaceMesh;paint?:readonly InterchangePaint[];edgeBreaks?:readonly EdgeBreak[];}
export interface SurfaceMesh {lotSlope?:{grade:number;x:number;z:number};mappedWaterM2?:number;inland?:import("../app/inland-water").Sheet;positions:Float32Array;indices:Uint32Array;interval?:readonly [number,number];overlays?:SurfaceOverlays;
 /** Terrain tiles: the roadside trees placed on this tile by the streaming installer, shared with their trunk colliders. */
 trees?:readonly PlacedTree[];
 /** Terrain tiles: the rest of the forest, drawn only (src/render/look/forest-fill.ts, FILL_STRIDE numbers a tree, route frame). */
 forest?:Float32Array;
 /** Terrain tiles: points the roadside grass stands between (src/render/look/verge-strips.ts, route frame). */
 verge?:Float32Array;
 /** Road sign faces (kind 'sign'): the panel each run of vertices shows, with 0..1 uvs mapped onto its texture slot at install. */
 signPanels?:readonly SignPanel[];
 signFrames?:readonly SignFrame[];
 /** What cars meet of it, where that is not all that is drawn: only the overhead signs, or a smooth wall in place of a rail and its posts. */
 solid?:Uint32Array;
 /** Terrain tiles of a joined race route: ground cover by material, grouped by the installer in the section's own frame. */
 groundCover?:Readonly<Record<string,readonly number[]>>;
 /** Terrain: the vertices, from and to, of the blocks of rock that stand on it (src/world/rock-pieces.ts). They are no second sheet of ground. */
 blocks?:readonly [number,number];
 /** Roadside buildings (kind 'building'): what is drawn for these solid walls (src/world/building-shapes.ts), relative to the same anchor. */
 facades?:readonly FacadeMesh[];
 /** Terrain tiles of a joined race route: where this ground lies on the ground map (src/world/land-map.ts). */
 land?:LandPlace;
 /** What grows on that land beyond the detailed trees. */
 cards?:readonly LandCardPart[];
 /** What is built there beyond the first row, with the places of its street lamps and railways. */
 things?:LandThings;
 /** What stops a car on this land besides the planted trees, route frame; `solidLand` once the tile stands in its place, with an index by place (src/world/solid-land.ts). */
 solids?:Pick<SolidLand,'close'|'things'|'up'>;solidLand?:SolidLand;
 /** Render buffers built ahead of time in the tile worker (src/app/tile-render-buffers.ts): of the whole surface, or per ground cover. */
 prepared?:{readonly surface?:readonly RenderPartition[];readonly cover?:Readonly<Record<string,readonly RenderPartition[]>>};}
import {buildFuelStations,type StaticSolid} from './fuel-stations';
import {DrawCandidates} from './draw-candidates';
import {stationsForRoute} from '../world/fuel-stations';
/** Streamed surface kinds: the package's three, plus the barriers, rails, bridge structure, water and roadside buildings (walls and roofs) graded at runtime. */
export type StreamedSurfaceKind='road'|'terrain'|'shoulder'|'barrier'|'rail'|'structure'|'shed-timber'|'weathering-steel'|'water-silty'|'water-clear'|'water-sea'|'building'|'roof'|'sign'|'sign-metal';
/** Streamed surfaces that stand up from the ground and cast a shadow. */
const CASTING_KINDS:ReadonlySet<StreamedSurfaceKind>=new Set(['barrier','rail','structure','shed-timber','weathering-steel','building','sign','sign-metal']);
export type {PreparedRoadMarkings} from './pavement-paint';
export interface WorldVisual {/** Distance to the nearest moving train, for its sound. */readonly trainM?:number;rehearseAnimals?():Mesh|undefined;readonly parked?:ParkedCars|null;/** Scenery that casts shadows. */readonly casters:SceneryCasters;/** Trees (look/forest.ts); the renderer moves them with the camera. */readonly forest:Forest;/** Street lights and the lamps seen as glows (look/night-lights.ts). */readonly lamps:NightLights;root:TransformNode;readonly land:LandGround|null;/** How high the water near the camera stands. */readonly waterLevels:WaterLevels|null;/** Finishes the hillside forest at once instead of a little each frame. */finishPlanting():void;road:SurfaceMesh;terrain:SurfaceMesh;roadChainageAt:ReturnType<typeof buildRoadChainageSampler>;roadMeshes:Mesh[];water:Mesh;trees:Mesh[];readonly treeCount:number;/** Roadside solids that cars collide with (route frame): fuel-station pumps, columns, chargers, shops and sign posts; road sign posts; energy pedestals and bollards. */readonly solids:readonly StaticSolid[];useStreamedSurfaces():void;planStreamedRoadMarkings(interval:readonly [number,number],anchor:Readonly<Vec3>):MarkingLine[]|undefined;prepareStreamedRoadMarkings(surface:SurfaceMesh,anchor:Readonly<Vec3>):PreparedRoadMarkings|undefined;installStreamedSurface(id:string,kind:StreamedSurfaceKind,surface:SurfaceMesh,uvs:readonly number[],anchor?:Readonly<Vec3>,partitions?:readonly RenderPartition[],markings?:PreparedRoadMarkings):()=>void;stageParts(pace:()=>Promise<void>,...surface:Parameters<WorldVisual['installStreamedSurface']>):Promise<{meshes:Mesh[];show():void;dispose():void}>;stageStreamedSurface(...surface:Parameters<WorldVisual['installStreamedSurface']>):{show():void;dispose():void};/** The world root was moved (floating origin). */originMoved():void;/** Lying snow: by height, and what a shower has left (snow-cover.ts). */readonly snow:SnowCover;setQuality:(profile:QualityProfile)=>number;/** Sun height (sine) and look for the buildings' lit windows and snowy roofs. */setAmbience:(sunY:number,look:SceneryLook,rooms?:number)=>void;update:(timeS:number,wetness:number,look:SceneryLook,focus?:VegetationPosition,warming?:boolean,vehicleSpeedMps?:number,localUp?:Readonly<Vec3>)=>void;dispose:()=>void;}
function makeMesh(scene:Scene,name:string,positions:number[],indices:number[],uvs:number[],colors?:number[]):Mesh {
 const m=new Mesh(name,scene),d=new VertexData(),n:number[]=[];d.positions=positions;d.indices=visualIndices(indices);d.uvs=uvs;VertexData.ComputeNormals(positions,d.indices,n);d.normals=n;if(colors)d.colors=colors;d.applyToMesh(m);m.receiveShadows=true;return m;
}
function seedRandom(seed:number){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
export function buildWorld(scene:Scene,route:WorldRoute,terrainGrid:TerrainGrid,profile:QualityProfile,surfaceMode:'legacy'|'streamed'='legacy'):WorldVisual {
 setGroundTier(profile.detail);
 const casters=new SceneryCasters(),root=new TransformNode('source-geographic-world',scene),materials:(PBRMaterial|StandardMaterial)[]=[],textures:BaseTexture[]=[],trees:Mesh[]=[];
 const {dispose:disposeStations,solids:stationSolids,places}=buildFuelStations(scene,route,stationsForRoute(route.id),root),solids:StaticSolid[]=[...stationSolids,...ferrySolids(route)];
 new DrawCandidates(scene,root,places);
 /** A box of a roadside object, from its centre and size in a frame turned to a heading. */
 const solidAt=(name:string,x:number,y:number,z:number,heading:number,w:number,h:number,d:number)=>solids.push({name,center:{x,y,z},halfExtents:{x:w/2,y:h/2,z:d/2},headingRad:heading});
 const asphaltSurface=scannedSurface(scene,'asphalt','clean_asphalt',3,profile.detail>1),groundSurface=scannedSurface(scene,'coastal-earth','forrest_ground_01',600,profile.detail>1),shoulderSurface=scannedSurface(scene,'gravel','gravel_ground_01',1,profile.detail>1);
  const barrierSurface=concreteBarrierSurface(scene),railSurface=steelRailSurface(scene),thinSteel=thinSteelSurface(scene),structureSurface=bridgeConcreteSurface(scene),weatheringSteel=weatheringSteelSurface(scene),shedTimber=shedTimberSurface(scene),waterSurfaces=riverWaterSurfaces(scene),buildings=facadeSurface(scene,profile.detail<2?FACADE_LAYER_PX_MINIMUM:FACADE_LAYER_PX);
  // Canyon legs (tools/scenery): rock, talus, dry grass and forest floor by zone, slope and aspect.
  // A joined race route (route.sections) has the canyon materials of every section that has scenery.
  const scenery=surfaceMode==='streamed'?sceneryFor(route.id):undefined;
  const canyonGround:Record<string,ScannedSurface>=scenery?canyonGroundSurfaces(scene,scenery,profile.detail>1):{};
  if(surfaceMode==='streamed')for(const section of route.sections){const own=sceneryFor(section.route.id);if(own)for(const [key,surface] of Object.entries(canyonGroundSurfaces(scene,own,profile.detail>1))){if(canyonGround[key])surface.dispose();else canyonGround[key]=surface;}}
  // Beyond the planted trees the ground is hillside, painted like the far land.
  const hillside=surfaceMode==='streamed'?new HillsideLand(scene,route):null;
  // Its outer part is left to the far mountains wherever those are drawn.
  const wideHills=new Set<Mesh>();let farLand=profile.farView>0&&profile.farTerrainStep>0;
 weatherConcrete(barrierSurface);weatherConcrete(structureSurface);
  const scanned=[asphaltSurface,groundSurface,shoulderSurface,barrierSurface,railSurface,thinSteel,structureSurface,weatheringSteel,shedTimber,buildings,...Object.values(waterSurfaces),...Object.values(canyonGround)],asphalt=asphaltSurface.material,ground=groundSurface.material,shoulder=shoulderSurface.material;
 // What each surface is made of up close: worn lanes, long grass, streaked concrete (look/surface-look.ts).
 const surfaceArt=SurfaceArt.of(scene),looks=(kind:Parameters<typeof lookLike>[1],...surfaces:readonly ScannedSurface[])=>{for(const surface of surfaces)lookLike(scene,kind,surface.material,surface.minimumMaterial);};
 looks('road',asphaltSurface);looks('land',groundSurface,...Object.values(canyonGround));looks('stone',shoulderSurface);looks('barrier',barrierSurface);waterOn(scene,'sheet',...Object.values(waterSurfaces).flatMap(s=>[s.material,s.minimumMaterial]));looks('concrete',structureSurface);
 lookLike(scene,'concrete',...scene.materials.filter(m=>/^fuel-station-(concrete-forecourt|island-curb|column)/.test(m.name)));
 lookLike(scene,'land',...scene.materials.filter(m=>m.name==='fuel-station-fill-embankment'));
 // Christmas: one snow cover over everything that stands outside, and lights on houses, trees and fuel stops.
 // Fields, woods, streets and water of the mapped land, in the ground's own materials (joined race route only).
 const land=route.sections.length?new LandGround(scene,profile.shadows===0?'small':'full',undefined,section=>{const own=route.sections[section-1]!.route,out:number[]=[];for(let m=0;m<=own.length;m+=20){const p=own.sample(m);out.push(p.x,p.z);}return out;}):null;
 land?.on(...[groundSurface,...Object.values(canyonGround)].flatMap(s=>[s.material,s.minimumMaterial]));if(hillside)land?.onHill(hillside.material);
 const waterLevels=land?new WaterLevels(land.corners):null;
 const snow=new SnowCover(),lights=new ChristmasLights(scene,root),lamps=new NightLights(scene);
 const snowOn=(kind:Parameters<SnowCover['on']>[0],...surfaces:readonly ScannedSurface[])=>{for(const surface of surfaces)snow.on(kind,surface.material,surface.minimumMaterial);};
 snowOn('ground',groundSurface,shoulderSurface,...Object.values(canyonGround));snowOn('road',asphaltSurface);snowOn('object',barrierSurface,railSurface,structureSurface,weatheringSteel,shedTimber);
 snow.on('object',...scene.materials.filter(m=>m.name.startsWith('fuel-station-')));
 for(const mesh of scene.meshes.slice())if(mesh instanceof Mesh&&mesh.name.endsWith('-canopy-fascia'))lights.addCanopy(mesh);
 const scannedMeshBindings:{mesh:Mesh;sourceMaterial:PBRMaterial;surface:ScannedSurface}[]=[];
 let minimumSurfaceActive=profile.detail<2;const ranges=new DrawRanges(profile.detail);
 const bindScannedMesh=(mesh:Mesh,surface:ScannedSurface)=>{
  scannedMeshBindings.push({mesh,sourceMaterial:surface.material,surface});
  mesh.material=minimumSurfaceActive?surface.minimumMaterial:surface.material;
 };
 // The hillside is pulled forward in depth (hillside.ts), and a side road lies only 20 cm above it: from afar the hill would
 // cover the pavement and leave its painted lines lying on the grass. So pavement and gravel come forward a little more.
 for(const surface of [asphaltSurface,shoulderSurface])for(const m of [surface.material,surface.minimumMaterial]){m.zOffset=surface===asphaltSurface?-1.6:-1.3;m.zOffsetUnits=surface===asphaltSurface?-3.2:-2.6;}
 const white=new StandardMaterial('carriageway-white-lines',scene);white.diffuseColor=new Color3(0.83,0.85,0.8);white.emissiveColor=new Color3(0.04,0.04,0.035);white.specularColor=Color3.Black();materials.push(white);
 const yellow=new StandardMaterial('carriageway-yellow-median-line',scene);yellow.diffuseColor=new Color3(0.9,0.65,0.13);yellow.specularColor=Color3.Black();materials.push(yellow);
 // Paint is 1.5 cm proud of the pavement. With the 6 cm near plane a 24-bit depth buffer
 // cannot separate that beyond ~100 m, so pull the paint forward in depth (polygon offset)
 // as decals are; it changes no geometry.
 // The lines are feathered ribbons: coverage comes from the paint texture (paint-texture.ts).
 const coverage=paintTexture(scene);textures.push(coverage);
 for(const line of [white,yellow]){line.zOffset=-2;line.zOffsetUnits=-4;line.opacityTexture=coverage;}
 const grooves=threeValleyRumbleSpans(route);
 const rumble=grooves.length?new StandardMaterial('centreline-rumble-strips',scene):undefined;
 if(rumble){rumble.diffuseColor=new Color3(.095,.095,.09);rumble.specularColor=Color3.Black();rumble.zOffset=-1.8;rumble.zOffsetUnits=-3.6;materials.push(rumble);const texture=rumbleTexture(scene);textures.push(texture);rumble.opacityTexture=texture;}
 const {samples,positions:rpos,indices:ridx,uvs:ruv}=buildRoadGeometry(route);
 // Streamed surfaces supply their own checked shoulders. The Hope drive also streams tree placement.
 const groundGeometry=buildGroundGeometry(terrainGrid,samples,surfaceMode==='legacy'),{positions:spos,indices:sidx}=groundGeometry.shoulder;
 const terrainSurface=groundGeometry.surface,terrainTriangles=groundGeometry.terrain.indices.length/3;
 const roadSurface={positions:new Float32Array(rpos),indices:new Uint32Array(ridx)};
 const roadChainageAt=buildRoadChainageSampler(roadSurface,samples.map(sample=>sample.chainage));
 // Only the legacy world stands its signs and trees on this: the streamed one never asks.
 let ownGround:SurfaceSampler|undefined;const groundSampler=()=>ownGround??=new SurfaceSampler([terrainSurface,roadSurface]);
 // Every original triangle and metre-scaled UV survives. Smaller bounds let
 // the camera cull distant bends instead of submitting the entire highway.
 const unbindScannedMesh=(mesh:Mesh)=>{for(let i=scannedMeshBindings.length-1;i>=0;i--)if(scannedMeshBindings[i]!.mesh===mesh)scannedMeshBindings.splice(i,1);};
 // Retain the source vertex of each corner across atlas pages and spatial splits.
 const beds=new WeakSet<Float32Array>();
 const signSources=new WeakMap<Mesh,number[]>();
 function installPartitions(name:string,partitions:readonly RenderPartition[],material:PBRMaterial|StandardMaterial,surface?:ScannedSurface,reclaim?:Array<()=>void>){
  return partitions.map(chunk=>{
   const mesh=new Mesh(name+'-'+chunk.key,scene),data=new VertexData();
   // The transparent grooves are below the painted line, even when the alpha-sorted meshes overlap.
   if(name==='road-marking-rumble')mesh.alphaIndex=0;
   let released=false;
   reclaim?.push(()=>{if(released)return;unbindScannedMesh(mesh);mesh.dispose(false,false);released=true;});
   try{
    data.positions=chunk.positions;data.indices=chunk.indices;data.normals=chunk.normals;data.uvs=chunk.uvs;data.colors=chunk.colors;
    if(chunk.sourceVertices)signSources.set(mesh,chunk.sourceVertices);
    data.applyToMesh(mesh);if(chunk.land){
     // The CPU lookup retains integer section numbers. A quarter step on the GPU
     // marks real beds without another material, varying or draw-time uniform.
     const coords=beds.has(chunk.land)?chunk.land.slice():chunk.land;
     if(coords!==chunk.land)for(let i=2;i<coords.length;i+=3)coords[i]!+=.25;
     mesh.setVerticesData(LAND_ATTRIBUTE,coords,false,3);
    }mesh.parent=root;{const own=surface&&chunk.key.startsWith(THIN_PARTITION)?thinSteel:surface;if(own)bindScannedMesh(mesh,own);else mesh.material=material;}if(chunk.land&&!beds.has(chunk.land))waterLevels?.add(mesh,chunk.land,chunk.positions);if(chunk.land&&land&&surface)land.corners.add(mesh,chunk.land,beds.has(chunk.land));mesh.receiveShadows=true;mesh.useVertexColors=false;return mesh;
   }catch(error){
    if(!reclaim){unbindScannedMesh(mesh);mesh.dispose(false,false);}
    throw error;
   }
  });
 }
 function spatialSurface(name:string,positions:ArrayLike<number>,indices:ArrayLike<number>,uvs:ArrayLike<number>,material:PBRMaterial|StandardMaterial,colors:number[]=[],surface?:ScannedSurface,reclaim?:Array<()=>void>,partitions?:readonly RenderPartition[]){
  return installPartitions(name,partitions??partitionSurface(positions,indices,uvs,colors),material,surface,reclaim);
 }
 const initialRoadMeshes=surfaceMode==='legacy'?spatialSurface('source-backed-road',rpos,ridx,ruv,asphalt,[],asphaltSurface):[],roadMeshes=[...initialRoadMeshes];
 const initialShoulderMeshes=surfaceMode==='legacy'?spatialSurface('road-shoulders',spos,sidx,groundUvMetres(spos),shoulder,[],shoulderSurface):[];
 const {positions:terrainPos,indices:tidx,uvs:tuv,colors}=groundGeometry.terrain;
 const initialTerrainMeshes=surfaceMode==='legacy'?spatialSurface('source-terrain',terrainPos,tidx,tuv,ground,colors,groundSurface):[];
 // Essential road markings have the same size and geometry on every quality preset.
 const tileMarkings=surfaceMode==='streamed'&&route.data.meshStationSpacingM===12;
 function planMarkings(rows:typeof samples,lay?:Lay,around?:typeof samples):MarkingLine[]{
  // Lay the paint on the pavement it belongs to, cut at every pavement triangle edge: the
  // route height sits below the baked deck on bridges and crests, and each tile's twisted
  // crossfall quads fold above the straight chords between rows (see marking-drape.ts).
  // The other direction's carriageway is modelled, mirrored across the median barrier.
  // A leg that is undivided except in its divided spans paints each run its own way.
  const west=(s:number)=>westboundProfile(route.id,s);
  const gap=(chainage:number)=>medianAt(route.id,chainage).gapM,opposite=(chainage:number)=>route.hasOppositeCarriageway(chainage),hov=(chainage:number)=>hovLineAt(route.id,chainage);
  const lines=route.undivided
   ?(route.data.dividedSpans?.length?mixedMarkingLines(rows,c=>route.undividedAt(c),opposite,lay,around,gap,c=>route.dividedShare(c),passingZones(route),hov,c=>eastHasExtra(route,c),west):twoWayMarkingLines(rows,lay,passingZones(route),c=>eastHasExtra(route,c)))
   :carriagewayMarkingLines(rows,opposite,lay,around,gap,undefined,hov,west);
  return grooves.length?[...lines,...rumbleMarkingLines(rows,grooves,lay,c=>eastHasExtra(route,c))]:lines;
 }
 function wholeRouteMarkings():PreparedRoadMarkings{
  const lines=planMarkings(samples),strips=markingStrips(lines),center=featherStrip(strips.center),edges=featherStrip(strips.edges),r=rumbleStrip(lines);
  return {center:partitionSurface(center.positions,center.indices,center.uvs,[]),edges:partitionSurface(edges.positions,edges.indices,edges.uvs,[]),...(r.indices.length?{rumble:partitionSurface(r.positions,r.indices,r.uvs,[])}:{})};
 }
 function installMarkings(markings:PreparedRoadMarkings,reclaim?:Array<()=>void>){
  return [...installPartitions('road-marking-median-line',markings.center,yellow,undefined,reclaim),
   ...installPartitions('road-marking-white-lines',markings.edges,white,undefined,reclaim),...(rumble?installPartitions('road-marking-rumble',markings.rumble??[],rumble,undefined,reclaim):[])];
 }
 /** The main line's paint of a road tile, still to be laid on its pavement (pavement-paint.ts). */
 function planStreamedRoadMarkings(interval:readonly [number,number],anchor:Readonly<Vec3>):MarkingLine[]|undefined{
  return tileMarkings?planMarkings(tileMarkingSamples(samples,interval,anchor),'later',tileMarkingSurround(samples,interval,anchor)):undefined;
 }
 function prepareStreamedRoadMarkings(surface:SurfaceMesh,anchor:Readonly<Vec3>):PreparedRoadMarkings|undefined{
  if(!tileMarkings)return undefined;
  if(!surface.interval)throw new Error('Missing marking interval');
  return laidPaint(planStreamedRoadMarkings(surface.interval,anchor)!,surface);
 }
 if(!tileMarkings)installMarkings(wholeRouteMarkings());
 const wm=new PBRMaterial('moving-coastal-water',scene);wm.albedoColor=new Color3(0.025,0.12,0.145);wm.metallic=0;wm.roughness=.3;materials.push(wm);
 const plainSea=new StandardMaterial('coastal-water-minimum',scene);plainSea.diffuseColor=wm.albedoColor;plainSea.specularColor=Color3.Black();lightPlainly(plainSea,true);materials.push(plainSea);waterOn(scene,'sheet',wm,plainSea);
 // Its waves are worked out on it (look/water.ts), so a still sheet of a few triangles is all the shape it needs.
 const water=MeshBuilder.CreateGround('Howe-Sound',{width:24000,height:24000,subdivisions:32},scene);water.position.set(0,terrainGrid.waterLevelLocal,0);
 // A joined race route's frame is centred far from the first package's sea: put the water back where that package had it.
 const waterPlane=(terrainGrid as TerrainGrid&{waterPlane?:{centre:Vec3;rotation:{x:number;y:number;z:number;w:number}}}).waterPlane;
 if(waterPlane){water.position.set(waterPlane.centre.x,waterPlane.centre.y,waterPlane.centre.z);water.rotationQuaternion=new Quaternion(waterPlane.rotation.x,waterPlane.rotation.y,waterPlane.rotation.z,waterPlane.rotation.w);}if(waterLevels){const up=water.rotationQuaternion?Vector3.Up().applyRotationQuaternion(water.rotationQuaternion):Vector3.Up();waterLevels.sea={at:water.position,up};}water.parent=root;water.material=minimumSurfaceActive?plainSea:wm;water.receiveShadows=true;water.metadata={drawnLate:1};
 // Trees: the planted ones chosen by the tree budget, and the drawn-only forest each streamed tile brings.
 const forest=new Forest(scene,root);casters.add(forest.shadowMesh);forest.verge.land=land;bindScannedMesh(forest.verge.banks.mesh,shoulderSurface);
 /** Longitude, latitude and height above the sea of a stretch: what decides which kinds of tree grow there. */
 const forestGround=(interval:readonly [number,number]):ForestGround=>{const p=route.sample(Math.min(route.length,Math.max(0,(interval[0]+interval[1])/2)));return {lon:p.lon,lat:p.lat,seaOffsetM:p.height+17-p.y};};
 const cards=land?new LandCards(scene,FOLIAGE_SPECIES.map((_,i)=>{const canvas=Object.assign(document.createElement('canvas'),{width:256,height:256});paintFoliageVariant(i,canvas.getContext('2d')!,256);return canvas;}),profile.shadows===0?CARD_LAYER_PX_SMALL:CARD_LAYER_PX):null;if(cards){snow.on('conifer',cards.material);void farTreePictures(FOLIAGE_SPECIES.length).then(pictures=>cards.repaint(pictures)).catch(()=>undefined);}
 const things=land?new LandThingsMaterial(scene):null;if(things)snow.on('object',things.material);const parked=land?new ParkedCars(scene,root):null;if(parked)snow.on('object',parked.material);const trains=things?new LandTrains(things,root):null,animals=things?new LandAnimals(things,root):null;
 // In the Hope drive the bootstrap grid covers only the launch area. Anchor
 // estimated conifers to the actual resident triangles, with no effect on physics.
 // Highway 1 legs beyond Hope plant their own stretches the same way.
 const tileVegetation=vegetationForRoute(route);
 const streamTrees=surfaceMode==='streamed'&&(!!tileVegetation||route.sections.length>0);
 function makeTrees(tile?:{mesh:SurfaceMesh;anchor:Readonly<Vec3>;interval:readonly [number,number]}):TreeInstance[]{
  // Hope tiles: per-stretch planting from tools/vegetation (see src/render/roadside-trees.ts).
  // The streaming installer places them once (they also get trunk colliders); draw exactly those.
  const placed=tile?.mesh.trees??(tile&&tileVegetation?placeTileTrees({route,spec:tileVegetation,sampler:new SurfaceSampler([tile.mesh],48),anchor:tile.anchor,interval:tile.interval,
   inLocalWater:localTreeWater(route,terrainGrid.waterLevelLocal,tile.interval)}):null);
  if(tile&&placed){const mix=new GroundMix(forestGround(tile.interval));return treeInstances(placed,1).map((instance,i)=>({...instance,drawn:dressPlanted(placed[i]!,placed[i]!.yaw/(Math.PI*2)%1,mix)}));}
  // Whole-route (legacy) forest, unchanged from the original game.
  const random=seedRandom(68211),sampler=groundSampler(),count=1800,population:TreeInstance[]=[],mix=new GroundMix(forestGround([0,Math.min(20000,route.length)]));
  for(let i=0;i<count;i++){
   const station=random()*route.length,p=route.sample(station),side=random()<.5?-1:1;
   // Keep clear of the other direction's carriageway and its verge on the median side.
   const clear=side<0&&route.hasOppositeCarriageway(station)?-oppositeAt(route,station,p.width).vergeOuterM+8:p.width/2+12;
   const offset=clear+random()**1.6*470;
   const x=p.x+Math.cos(p.heading)*offset*side,z=p.z-Math.sin(p.heading)*offset*side;
   const hit=sampler.sample(x,z);
   if(!hit)continue;
   const y=hit.height;
   if(hit.surfaceIndex===1||hit.triangleIndex>=terrainTriangles||y<terrainGrid.waterLevelLocal+2)continue;
   const size=.65+random()*.8,variation=coastalTreeVariation(x,z),width=size*variation.widthScale;
   const leaves=new Float32Array(16);Matrix.Compose(new Vector3(width,size,width),Quaternion.FromEulerAngles(0,random()*.15,0),new Vector3(x,y+10.4*size,z)).copyToArray(leaves,0);
   const trunk=Matrix.Compose(new Vector3(size,size,size),Quaternion.Identity(),new Vector3(x,y+10*size,z)).asArray();
   population.push({x,z,variant:variation.variant,leaves,trunk,drawn:dressPlanted({x,y,z,heightM:size*20.3,widthScale:variation.widthScale,species:FOLIAGE_SPECIES[variation.variant]!.key as TreeSpecies},coordinateHash(x,z,77),mix)});
  }
  return population;
 }
 /** Trees that fill the woods are drawn from Medium up (docs/SURROUNDINGS.md). */
 let grownTrees=profile.detail>1;
 const tileTrees=new Map<string,ReturnType<typeof makeTrees>>();
 let population=streamTrees?[]:makeTrees(),selection=new VegetationSelection(population,VEGETATION_REFRESH_M,streamTrees?PLANTED_RESERVE_M:0);
 let drawnTrees:readonly TreeInstance[]=[];
 let treeBudget=profile.trees,treeFocus:VegetationPosition=route.sample(0);
 const selectTrees=(focus:VegetationPosition,reset=false)=>{
  treeFocus={x:focus.x,z:focus.z};
  // A newly empty selection reports no change, but the previous tile's
  // instance buffers must still be cleared when the last tile leaves.
  const selected=selection.update(treeFocus,treeBudget)??(reset?[]:null);
  if(selected===null)return;
  drawnTrees=selected.map(id=>population[id]!);
  // All of them, or those within the budget: then the last ones come in a little before the edge, for the choice holds while the car goes 25 m.
  let far=0;const all=drawnTrees.length>=population.length;if(!all)for(const t of drawnTrees)far=Math.max(far,(t.x-focus.x)**2+(t.z-focus.z)**2);far=Math.sqrt(far);
  const reach=streamTrees?plantedReach(far):Math.max(40,far-36);
  forest.setPlanted(drawnTrees.map(tree=>tree.drawn).filter((tree):tree is ForestTree=>!!tree),all?0:reach);lamps.setLitTrees(lights.selectTrees(drawnTrees,treeFocus));
  // Cards stand in for the trees beyond the farthest detailed one; where all are drawn, none does: the same tree stood there twice, in two shapes.
  cards?.setTrees(all?Infinity:streamTrees?reach:far-36);
 };
 const refreshTileTrees=()=>{
  population=[];
  for(const trees of tileTrees.values())for(const tree of trees)if(grownTrees||!tree.grown)population.push(tree);
  selection=new VegetationSelection(population,VEGETATION_REFRESH_M,streamTrees?PLANTED_RESERVE_M:0);
  selectTrees(treeFocus,true);
 };
 /** The small parts of buildings: near only, and left out on Minimum. */
 const facadeDetails=new Set<Mesh>();let detailRangeM=0;
 const rangeDetail=(mesh:Mesh)=>{mesh.removeLODLevel(null as unknown as Mesh);mesh.setEnabled(detailRangeM>0);if(detailRangeM>0){
  mesh.addLODLevel(detailRangeM,null);mesh.metadata={...mesh.metadata,facadeRange:detailRangeM};
 }};
 trees.push(...forest.meshes);
 const signAtlas=new SignAtlas(scene);
 const setQuality=(next:QualityProfile)=>{forest.state.smooth=next.samples>1&&next.post>0;
  setGroundTier(next.detail);
  signAtlas.setShare(next.shadows===0?SIGN_PAGE_SHARE_MINIMUM:1);
  treeBudget=next.trees;forest.setDetail(next.detail);surfaceArt.detail=next.detail;if(streamTrees&&grownTrees!==next.detail>1){grownTrees=next.detail>1;refreshTileTrees();}else selectTrees(treeFocus);farLand=next.farView>0&&next.farTerrainStep>0;hillside?.forest.setShare(hillForestShare(next));for(const mesh of wideHills)if(mesh.isEnabled(false)===farLand)mesh.setEnabled(!farLand);minimumSurfaceActive=next.detail<2;
  for(const binding of scannedMeshBindings)binding.mesh.material=minimumSurfaceActive?binding.surface.minimumMaterial:binding.sourceMaterial;
  ranges.setDetail(next.detail);detailRangeM=FACADE_DETAIL_RANGES_M[next.detail]!;for(const mesh of facadeDetails)rangeDetail(mesh);
  for(const surface of scanned)surface.setDetail(next.shadows>0,next.anisotropy,next.detail>1);
  // The mapped land (docs/SURROUNDINGS.md). Its ground is drawn at every level; what stands on it from Medium up, as far as the render distance reaches.
  land?.setRich(next.detail>1);land?.corners.use(next.detail<2);land?.setAnisotropy(Math.min(8,next.anisotropy));const reach=landReach(next);
  cards?.setDistance(reach.farM,reach.rowsM);things?.setDistance(reach.farM,reach.smallM);trains?.setDistance(reach.trainsM);animals?.setDistance(reach.animalsM);parked?.setDetail(next.detail,reach.smallM);return selection.count;
 };setQuality(profile);
 // Road signs are authored placement estimates, clearly separate from surveyed geometry.
 // The lettered face looks back down the road at approaching drivers (a plane is drawn from its
 // front only); a plain aluminium back and two galvanised posts stand behind it.
 const signMetal=new StandardMaterial('sign-galvanised-back',scene);signMetal.diffuseColor=new Color3(.55,.56,.57);signMetal.specularColor=new Color3(.08,.08,.08);materials.push(signMetal);
 function sign(s:number,text:string){const p=route.sample(s),side=p.width/2+ROADSIDE_M+1.2,x=p.x+Math.cos(p.heading)*side,z=p.z-Math.sin(p.heading)*side,y=groundSampler().sampleHeight(x,z);if(y===undefined)return;
  const fx=Math.sin(p.heading),fz=Math.cos(p.heading),rx=Math.cos(p.heading),rz=-Math.sin(p.heading);
  for(const d of [-1.1,1.1]){const post=MeshBuilder.CreateCylinder('sign-post',{height:3.65,diameter:.11,tessellation:10},scene);post.position.set(x+rx*d+fx*.09,y+1.825,z+rz*d+fz*.09);post.parent=root;post.material=signMetal;solidAt('sign-post',post.position.x,post.position.y,post.position.z,p.heading,.11,3.65,.11);}
  const st=new DynamicTexture('highway-sign',{width:1024,height:512},scene,true);textures.push(st);const c=st.getContext();c.fillStyle='#155c46';c.fillRect(0,0,1024,512);c.strokeStyle='#e6ede5';c.lineWidth=12;c.strokeRect(15,15,994,482);c.fillStyle='#ffffff';c.font='bold 70px sans-serif';const parts=text.split('|');parts.forEach((line,i)=>c.fillText(line,65,135+i*110));st.update();const sm=new StandardMaterial('sign-text',scene);sm.diffuseTexture=st;sm.specularColor=Color3.Black();materials.push(sm);
  const board=MeshBuilder.CreatePlane('road-sign',{width:3.5,height:1.75},scene);board.position.set(x,y+2.75,z);board.rotation.y=p.heading;board.material=sm;board.parent=root;
  const back=MeshBuilder.CreatePlane('road-sign-back',{width:3.5,height:1.75},scene);back.position.set(x+fx*.03,y+2.75,z+fz*.03);back.rotation.y=p.heading+Math.PI;back.material=signMetal;back.parent=root;}
 // Routes with surveyed signage (src/world/road-signs.ts) draw it per streamed tile instead.
 if(!carriesRoadSigns(sectionRouteIds(route.id)))sign(Math.min(130,route.length*.05),'TRANS-CANADA|EAST  →|West Vancouver');
 // Fictional gameplay energy points, only where a route has no fuel stations of its own (game.ts, serviceChainages): beside
 // those they serve nothing, and a mapped lamp post can stand on the same spot.
 const stationShell=new PBRMaterial('energy-station-shell',scene);stationShell.albedoColor=new Color3(.79,.82,.76);stationShell.metallic=.3;stationShell.roughness=.32;materials.push(stationShell);
 const stationTrim=new PBRMaterial('energy-station-trim',scene);stationTrim.albedoColor=new Color3(.04,.12,.13);stationTrim.metallic=.5;stationTrim.roughness=.25;materials.push(stationTrim);
 const stationLight=new StandardMaterial('energy-station-light',scene);stationLight.diffuseColor=new Color3(.28,.8,.68);stationLight.emissiveColor=new Color3(.21,.65,.51);materials.push(stationLight);
 for(const chainage of stationsForRoute(route.id).length?[]:[0,2000,4000,6000].filter(s=>s<route.length)){
  const p=route.sample(chainage),x=p.x+Math.cos(p.heading)*(p.width/2+ROADSIDE_M+1.2),z=p.z-Math.sin(p.heading)*(p.width/2+ROADSIDE_M+1.2);
  const corners=[[-1.2,-1.55],[1.2,-1.55],[-1.2,1.55],[1.2,1.55]] as const;
  const heights=corners.map(([cx,cz])=>groundSampler().sampleHeight(x+Math.cos(p.heading)*cx+Math.sin(p.heading)*cz,z-Math.sin(p.heading)*cx+Math.cos(p.heading)*cz));
  if(heights.some(y=>y===undefined))continue;const padTop=Math.max(...heights as number[])+.16;
  const node=new TransformNode('fictional-energy-point-'+chainage,scene);node.parent=root;node.position.set(x,padTop,z);node.rotation.y=p.heading;
  const basePositions=corners.flatMap(([cx,cz],i)=>[cx,heights[i]!-padTop-.015,cz]).concat(corners.flatMap(([cx,cz])=>[cx,0,cz]));
  const base=makeMesh(scene,'station-base',basePositions,[0,1,2,1,3,2,4,6,5,5,6,7,0,4,1,1,4,5,2,3,6,3,7,6,0,2,4,2,6,4,1,5,3,3,5,7],new Array(16).fill(0));base.parent=node;bindScannedMesh(base,shoulderSurface);
  const shell=MeshBuilder.CreateBox('energy-pedestal',{width:.68,height:1.65,depth:.44},scene);shell.parent=node;shell.position.set(.4,.825,0);shell.material=stationShell;
  // Pedestal with its rounded cap (to 2.04 m), and the two bollards, are solid.
  const local=(lx:number,lz:number)=>[x+Math.cos(p.heading)*lx+Math.sin(p.heading)*lz,z-Math.sin(p.heading)*lx+Math.cos(p.heading)*lz] as const;
  {const [px,pz]=local(.4,0);solidAt('energy-pedestal',px,padTop+1.02,pz,p.heading,.68,2.04,.44);}
  for(const bz of [-1.1,1.1]){const [bx,bzw]=local(-.65,bz);solidAt('energy-bollard',bx,padTop+.4,bzw,p.heading,.12,.8,.12);}
  const top=MeshBuilder.CreateCylinder('pedestal-rounded-cap',{diameter:.68,height:.44,tessellation:24},scene);top.parent=node;top.rotation.x=Math.PI/2;top.position.set(.4,1.7,0);top.material=stationShell;
  const display=MeshBuilder.CreatePlane('energy-display',{width:.48,height:.53},scene);display.parent=node;display.position.set(.4,1.25,-.228);display.material=stationLight;
  const cable=MeshBuilder.CreateTube('station-abstract-energy-loop',{path:[new Vector3(.72,1.35,0),new Vector3(1,.9,0),new Vector3(1,.35,0),new Vector3(.76,.3,0),new Vector3(.68,.85,0)],radius:.025,tessellation:8},scene);cable.parent=node;cable.material=stationTrim;
  for(const z of [-1.1,1.1]){const bollard=MeshBuilder.CreateCylinder('energy-bollard',{height:.8,diameter:.12,tessellation:10},scene);bollard.parent=node;bollard.position.set(-.65,.4,z);bollard.material=stationLight;}
 }
 const removeMeshIdentity=(array:Mesh[],mesh:Mesh)=>{for(let i=array.length-1;i>=0;i--)if(array[i]===mesh)array.splice(i,1);};
 let streamedSurfacesActive=surfaceMode==='streamed';
 const useStreamedSurfaces=()=>{
  if(streamedSurfacesActive)return;
  for(const mesh of [...initialRoadMeshes,...initialShoulderMeshes,...initialTerrainMeshes])mesh.setEnabled(false);
  for(const mesh of initialRoadMeshes)removeMeshIdentity(roadMeshes,mesh);
  streamedSurfacesActive=true;
 };
 // Sign backs, posts and cantilevers: galvanised, drawn from outside only (the lettered face is in front of the back plate).
 const signMetalSurface=galvanisedSignSurface(scene);scanned.push(signMetalSurface);snowOn('object',signMetalSurface);
 const streamedScanned:Record<StreamedSurfaceKind,ScannedSurface>={road:asphaltSurface,terrain:groundSurface,shoulder:shoulderSurface,barrier:barrierSurface,rail:railSurface,structure:structureSurface,'weathering-steel':weatheringSteel,'shed-timber':shedTimber,'water-silty':waterSurfaces.silty,'water-clear':waterSurfaces.clear,'water-sea':waterSurfaces.sea,building:buildings,roof:buildings,sign:signMetalSurface,'sign-metal':signMetalSurface};
 /** Sign faces of a tile: each panel's uvs mapped onto its atlas slot, one mesh set per atlas page. */
 const installSignFaces=(id:string,surface:SurfaceMesh,uvs:readonly number[],reclaim:Array<()=>void>):Mesh[]=>{
  const mapped=uvs.slice(),byPage=new Map<number,number[]>(),vertexPage=new Int32Array(surface.positions.length/3).fill(-1);
  for(const panel of surface.signPanels??[]){
   const {page,rect}=signAtlas.acquire(panel.key,panel.art,panel.widthM,panel.heightM);
   reclaim.push(()=>signAtlas.release(panel.key));
   for(let v=panel.firstVertex;v<panel.firstVertex+panel.vertexCount;v++){
    vertexPage[v]=page;mapped[v*2]=rect.u0+(rect.u1-rect.u0)*uvs[v*2]!;mapped[v*2+1]=rect.v0+(rect.v1-rect.v0)*uvs[v*2+1]!;
   }
  }
  // Coalesce tiles sharing a page until the next admitted picture.
  for(let i=0;i<surface.indices.length;i+=3){const page=vertexPage[surface.indices[i]!]!;if(page<0)continue;let list=byPage.get(page);if(!list)byPage.set(page,list=[]);list.push(surface.indices[i]!,surface.indices[i+1]!,surface.indices[i+2]!);}
  return [...byPage].flatMap(([page,indices])=>{
   const meshes=installPartitions(`streamed-sign-${id}-p${page}`,partitionSolidSurface(surface.positions,indices,mapped,[],undefined,false,true),signAtlas.material(page),undefined,reclaim);
   signAtlas.showAfterUpload(page,meshes);return meshes;
  });
 };
 /** The tile worker works out where the ground lies on the ground map; tiles prepared on the page get it here. */
 const onLandMap=(surface:SurfaceMesh,anchor:Readonly<Vec3>|undefined,parts:readonly RenderPartition[]):readonly RenderPartition[]=>surface.land&&land&&anchor?parts.map(part=>{
  const coords=part.land??landCoordinates(part.positions,anchor,surface.land!);
  if(surface.inland)beds.add(coords);
  return part.land?part:{...part,land:coords};
 }):parts;
 const streamedInstallations=new Map<string,{meshes:Mesh[];dispose:()=>void;rollback?:true}>();
 // Staging yields to the frame, so reserve its key before the first allocation, not only when the last slice completes.
 const stagingInstallations=new Set<string>();
 // Tile meshes never move on their own: their matrices are worked out once, and again only when the origin moves.
 const still=new Set<Mesh>();
 const originMoved=()=>{snow.setRoot(root.position);hillside?.setRoot(root.position);root.computeWorldMatrix(true);for(const mesh of still)mesh.freezeWorldMatrix();};
 function* installSteps(staged:Mesh[]|null,id:string,kind:StreamedSurfaceKind,surface:SurfaceMesh,uvs:readonly number[],anchor?:Readonly<Vec3>,partitions?:readonly RenderPartition[],markings?:PreparedRoadMarkings){
  if(!streamedSurfacesActive)throw new Error('Streamed surface mode is not enabled.');
  const key=`${id}:${kind}`;
  const outstanding=streamedInstallations.get(key);
  if(stagingInstallations.has(key)||(outstanding&&!outstanding.rollback))throw new Error(`Streamed surface is already installed or being installed: ${key}`);
  stagingInstallations.add(key);
  try{
  // A partial failed installation has no returned disposer for the streaming coordinator to own.
  // Finish that retained rollback before allocating a replacement with the same tile key.
  outstanding?.dispose();
  let first=scene.meshes.length;
  // Only take ownership of meshes made during this synchronous slice.
  function* pause(){
   if(!staged)return
   for(let i=first;i<scene.meshes.length;i++){
    const mesh=scene.meshes[i]
    if(mesh instanceof Mesh&&mesh.isEnabled(false)){
     mesh.setEnabled(false)
     staged.push(mesh)
    }
   }
   yield
   first=scene.meshes.length
  }
  function* paint(name:string,parts:readonly RenderPartition[],material:typeof white){
   for(const part of parts){
    const line=installPartitions(name,[part],material,undefined,reclaim)[0]!
    if(anchor)line.position.set(anchor.x,anchor.y,anchor.z)
    ranges.add(line,'marking')
    reclaim.push(()=>ranges.delete(line))
    if(staged)yield* pause()
   }
  }
  if(surface.positions.length%3!==0||surface.indices.length%3!==0||uvs.length!==(surface.positions.length/3)*2)throw new Error(`Streamed surface arrays are inconsistent: ${key}`);
  const reclaim:Array<()=>void>=[];
  const reclaimAll=()=>{
   const failures:unknown[]=[];
   for(const release of reclaim.splice(0)){try{release();}catch(error){reclaim.push(release);failures.push(error);}}
   if(failures.length)throw new AggregateError(failures,`Streamed surface resource cleanup incomplete: ${String(failures[0])}`);
  };
  let installed:Mesh[]=[],fixed:Mesh[]=[];const hills:Mesh[]=[];
  try{
   if(kind==='terrain'&&surface.land)land?.know(surface.land);
   // Barriers, rails and bridge structure keep their authored faces (a deck underside faces
   // down); ground kinds face up (mesh-geometry.ts partitionStreamedSurface).
   if(kind==='sign')installed=installSignFaces(id,surface,uvs,reclaim);
   else if(kind==='roof')installed=[]; // solid only: the walls' facades draw the roofs
   else if(kind==='building'){installed=[];for(const part of surface.facades??[]){
    const mesh=facadeMesh(scene,`streamed-building${part.detail?'-detail':''}-${id}-${part.key}`,part);mesh.parent=root;
    if(anchor)damageFacade(mesh,part,anchor);
    reclaim.push(()=>{facadeDetails.delete(mesh);ranges.delete(mesh);unbindScannedMesh(mesh);mesh.dispose(false,false);});
    bindScannedMesh(mesh,buildings);if(part.detail){facadeDetails.add(mesh);rangeDetail(mesh);}else ranges.add(mesh,'building');
    installed.push(mesh)
    if(staged){staged.push(mesh);mesh.setEnabled(false);yield;first=scene.meshes.length}
   }}
   else if(kind==='terrain'&&hillside&&(surface.groundCover&&Object.keys(surface.groundCover).length||scenery&&surface.interval&&anchor)){
    const groups=surface.groundCover??groundCoverGroups(scenery,route,surface.positions,surface.indices,anchor!,surface.interval!);
    const normals=surface.prepared?.cover?undefined:groundNormals(surface.positions,surface.indices);
    installed=[];for(const [key,indices] of Object.entries(groups)){
     const hill=key===HILL||key===HILL_WIDE?hillside.material:null,cover=hill?undefined:key===COAST_GROUND?groundSurface:canyonGround[key];
     if(!hill&&!cover)throw new Error(`Unknown ground cover: ${key}`);
     const parts=onLandMap(surface,anchor,surface.prepared?.cover?.[key]??partitionStreamedSurface(kind,surface.positions,indices,uvs,[],normals))
     for(const part of parts){
      const made=installPartitions(`streamed-terrain-${key}-${id}`,[part],hill??cover!.material,cover,reclaim)
     if(hill)for(const mesh of made){hills.push(mesh);if(key===HILL_WIDE){wideHills.add(mesh);mesh.setEnabled(!farLand);reclaim.push(()=>{wideHills.delete(mesh);});}}
      installed.push(...made)
      if(staged){for(const mesh of made){staged.push(mesh);mesh.setEnabled(false)}yield;first=scene.meshes.length}
     }
    }
   }else{
    installed=[]
    const parts=onLandMap(surface,anchor,partitions??surface.prepared?.surface??partitionStreamedSurface(kind,surface.positions,surface.indices,uvs))
    for(const part of parts){
     const [mesh]=installPartitions(`streamed-${kind}-${id}`,[part],streamedScanned[kind].material,streamedScanned[kind],reclaim)
     installed.push(mesh!)
     if(staged){staged.push(mesh!);mesh!.setEnabled(false);yield;first=scene.meshes.length}
    }
   }
   if(surface.inland){
    const {positions,indices,flow}=surface.inland,finish=waterSurfaces.clear;
    const current=flow.slice();
    // The sheet has no texture UVs. Pack a 0..32 quarter-metre shore
    // distance above the signed +/- 6 m/s current in 16-unit intervals.
    for(let i=0;i<current.length;i+=2)current[i]!+=100000+16*surface.inland.shore[i/2]!;
    const bed=surface.inland.depthM;
    if(bed&&bed.length===current.length/2)for(let i=0;i<bed.length;i++)current[2*i+1]+=16*(1+Math.round(16*Math.min(64,Math.max(0,bed[i]))));
    for(const mesh of spatialSurface('inland-'+id,positions,indices,current,finish.material,[],finish,reclaim)){
     if(anchor)mesh.position.set(anchor.x,anchor.y,anchor.z);
     mesh.useVertexColors=false;
     waterLevels?.addSheet(mesh);
    }
   }
   if(kind==='terrain'&&cards&&surface.cards)for(const part of surface.cards){const mesh=cards.mesh(`land-cards-${id}-${part.key}`,part);mesh.parent=root;if(anchor)mesh.position.set(anchor.x,anchor.y,anchor.z);reclaim.push(()=>{mesh.dispose(false,false);});if(staged)yield* pause();}
   if(kind==='terrain'&&things&&surface.things)for(const part of surface.things.parts){const mesh=things.tilePart(`land-things-${id}-${part.key}`,part);mesh.parent=root;if(anchor)mesh.position.set(anchor.x,anchor.y,anchor.z);reclaim.push(()=>{mesh.dispose(false,false);});if(staged)yield* pause();}
   if(kind==='terrain'&&surface.things?.lamps.length&&anchor){lamps.addStreetLamps(id,{heads:surface.things.lamps,anchor});reclaim.push(()=>lamps.removeStreetLamps(id));}
   if(kind==='terrain'&&surface.things?.walks?.length&&anchor)reclaim.push(addWalks(scene,surface.things.walks,anchor,surface.things.crossings,surface.things.cycles));
   if(kind==='terrain'&&trains&&animals&&surface.things&&anchor)reclaim.push(trains.add(surface.things.rails,anchor),animals.add(surface.things.animals,anchor));
   if(kind==='terrain'&&parked&&surface.things?.parked?.length&&surface.solidLand)reclaim.push(parked.add(id,surface.things.parked,surface.solidLand.things,surface.solidLand.up));
   if(kind==='terrain'&&streamTrees){
    if(!surface.interval||!anchor)throw new Error('Missing Hope terrain interval or anchor');
    const trees=makeTrees({mesh:surface,anchor,interval:surface.interval})
    if(staged)yield* pause()
    if(surface.forest?.length||surface.solidLand){
     reclaim.push(()=>forest.removeTile(id))
     forest.addTile(id,surface.forest??new Float32Array(0),forestGround(surface.interval),surface.solidLand)
     if(staged)yield* pause()
    }
    if(surface.verge?.length){
     const place=forestGround(surface.interval)
     reclaim.push(()=>forest.verge.removeTile(id))
     forest.verge.addTile(id,surface.verge,place,route.sample((surface.interval[0]+surface.interval[1])/2).height+17)
     if(staged)yield* pause()
    }
    tileTrees.set(id,trees)
    reclaim.push(()=>{tileTrees.delete(id);refreshTileTrees()})
    refreshTileTrees();
   }
   let laid=markings;
   if(kind==='road'&&tileMarkings){
    if(!surface.interval||!anchor)throw new Error('Missing marking interval or anchor');
    laid??=prepareStreamedRoadMarkings(surface,anchor)!;
    yield* paint('road-marking-median-line',laid.center,yellow)
    yield* paint('road-marking-white-lines',laid.edges,white)
    if(rumble&&laid.rumble?.length)yield* paint('road-marking-rumble',laid.rumble,rumble)
   }
   if(kind==='road'&&surface.overlays?.paint?.length){
    // Ramp, gore, lane-drop and crossroad paint, draped on the tile's pavement at its own level (a ramp under the highway keeps its lines).
    const drawn=(laid??laidPaint([],surface)).interchange
    if(drawn){
     yield* paint('interchange-marking-white',drawn.white,white)
     yield* paint('interchange-marking-yellow',drawn.yellow,yellow)
    }
   }
   if(kind==='sign'||kind==='sign-metal')for(const mesh of installed){
    const source=signSources.get(mesh);
    if(!source)continue;
    const points=Float32Array.from(mesh.getVerticesData('position')!), indices=Array.from(mesh.getIndices()!);
    let dynamic=false;
    reclaim.push(watchSign(surface.positions,(start,end)=>{
     let changed=false;
     for(let v=0;v<source.length;v++){
      const i=source[v]!*3;
      if(i<start||i>=end)continue;
      for(let k=0;k<3;k++)points[v*3+k]=surface.positions[i+k]!;
      changed=true;
     }
     if(!changed)return;
     const normals=flatSurfaceNormals(points,indices);
     if(!dynamic){
      mesh.setVerticesData('position',points,true,3);
      mesh.setVerticesData('normal',normals,true,3);
      dynamic=true;
     }else{
      mesh.updateVerticesData('position',points,true);
      mesh.updateVerticesData('normal',normals);
     }
    }));
   }
   if(kind==='building'&&surface.facades?.length)reclaim.push(lights.addBuildings(id,surface.facades,anchor??{x:0,y:0,z:0}));
   if(CASTING_KINDS.has(kind))for(const mesh of installed)if(!facadeDetails.has(mesh)){casters.add(mesh,kind==='barrier'||kind==='structure'?2:3);reclaim.push(()=>casters.remove(mesh));}
   for(const mesh of installed){
    mesh.useVertexColors=false;
    if(anchor)mesh.position.set(anchor.x,anchor.y,anchor.z);
    const ranged=kind==='building'?null:rangedKind(kind);if(ranged){ranges.add(mesh,ranged);reclaim.push(()=>ranges.delete(mesh));}
   }
   if(hills.length){
    if(staged)yield* pause()
    reclaim.push(yield* hillside!.add(hills,surface.interval!,id,mesh=>!surface.land&&!wideHills.has(mesh)))
    if(staged)first=scene.meshes.length
   }
  const last=scene.meshes.slice(first)
  fixed=last.filter((mesh):mesh is Mesh=>mesh instanceof Mesh&&mesh.parent===root);
  if(staged)for(const mesh of staged)if(mesh.parent===root)fixed.push(mesh)
  if(staged)for(const mesh of last)if(mesh instanceof Mesh&&mesh.isEnabled(false)){mesh.setEnabled(false);staged.push(mesh)}
  for(const mesh of fixed){mesh.freezeWorldMatrix();still.add(mesh);}
  let retiring=false,disposed=false;
  const dispose=()=>{
   if(disposed)return;
   if(!retiring){retiring=true;for(const mesh of fixed)still.delete(mesh);
    if(kind==='road')for(const mesh of installed)removeMeshIdentity(roadMeshes,mesh);}
   // Continue retiring every independent resource after a failure. The streaming coordinator
   // retains a failed cleanup lease and retries it; keep only callbacks that did not finish.
   reclaimAll();
   // Keep the key reserved until all resources are actually reclaimed, preventing duplicates.
   streamedInstallations.delete(key);disposed=true;
  };
  streamedInstallations.set(key,{meshes:installed,dispose});
  if(kind==='road')roadMeshes.push(...installed);
  return dispose;
  }catch(error){
   for(const mesh of fixed)still.delete(mesh);
   if(kind==='road')for(const mesh of installed)removeMeshIdentity(roadMeshes,mesh);
   try{reclaimAll();streamedInstallations.delete(key);}
   catch(cleanupError){
    const retry=()=>{reclaimAll();streamedInstallations.delete(key);};
    streamedInstallations.set(key,{meshes:[],dispose:retry,rollback:true});
    throw new AggregateError([error,cleanupError],`Streamed surface installation and rollback failed: ${String(error)}`);
   }
   throw error;
  }
  }finally{stagingInstallations.delete(key);}
 };

 const installStreamedSurface:WorldVisual['installStreamedSurface']=(...args)=>{
  const steps=installSteps(null,...args)
  let result=steps.next()
  while(!result.done)result=steps.next()
  return result.value
 }
 const stageParts:WorldVisual['stageParts']=async(pace,...args)=>{
  const meshes:Mesh[]=[]
  const steps=installSteps(meshes,...args)
  let result=steps.next()
  while(!result.done){
   try{await pace();if(scene.isDisposed)throw Error('Tile scene disposed')}
   catch(error){steps.throw(error);throw error}
   result=steps.next()
  }
  return {meshes,dispose:result.value,show(){
   for(const mesh of meshes)if(!mesh.isDisposed())mesh.setEnabled(!wideHills.has(mesh)||!farLand)
  }}
 }
 /** Creates a surface's meshes and buffers hidden, so the drawing of a new tile can be built over several frames; `show` puts them on screen. */
 const stageStreamedSurface=(...surface:Parameters<typeof installStreamedSurface>)=>{
  const first=scene.meshes.length,dispose=installStreamedSurface(...surface),made=scene.meshes.slice(first).filter(mesh=>mesh.isEnabled(false));
  for(const mesh of made)mesh.setEnabled(false);
  return {show:()=>{for(const mesh of made)if(!mesh.isDisposed())mesh.setEnabled(true);},dispose};
 };
 let dryHere=false,snowLook:SceneryLook|null=null,snowAt:{x:number;z:number;lon:number;lat:number;seaM:number}|null=null;
 /** Keeps the snow line of the mapped land where it lies here: looked up again every 400 m of road. */
 const placeSnow=(look:SceneryLook,focus?:VegetationPosition)=>{
  if(!land||!focus)return;
  if(!snowAt||Math.hypot(focus.x-snowAt.x,focus.z-snowAt.z)>400){
   const at=route.project(focus.x,focus.z).chainage,p=route.sample(at),climate=farClimate(p.lon,p.lat);
   snowAt={x:focus.x,z:focus.z,lon:p.lon,lat:p.lat,seaM:p.height+SEA_ABOVE_ELLIPSOID_M-p.y};dryHere=climate.dry>.5;
   buildings.setSnow(snowCover('winter',p.height+SEA_ABOVE_ELLIPSOID_M,p.lon,.5,0,p.lat));
  }else if(look===snowLook&&look!=='winter')return;
  // At Christmas the snow cover of the whole scenery lies on everything (snow-cover.ts).
  snowLook=look;
 };
 return {get trainM(){return trains?.nearestMovingM;},rehearseAnimals:()=>animals?.rehearse(),parked,casters,forest,lamps,root,snow,land,waterLevels,road:roadSurface,terrain:terrainSurface,roadChainageAt,roadMeshes,water,trees,solids,get treeCount(){return selection.count;},finishPlanting:()=>{while(hillside&&!hillside.forest.idle)hillside.forest.update(1e4);},useStreamedSurfaces,planStreamedRoadMarkings,prepareStreamedRoadMarkings,installStreamedSurface,stageParts,stageStreamedSurface,originMoved,setQuality,setAmbience:(sunY,look,rooms)=>{buildings.setAmbience(sunY,look,rooms);things?.setAmbience(sunY,rooms,snow.amount);cards?.setAmbience(sunY);},update:(time,wetness,look,focus,warming=false,vehicleSpeedMps=0,localUp)=>{
  things?.setClock(time);signAtlas.flush(warming?Infinity:2);
  snow.setLook(look);surfaceArt.season=groundSeason(look);hillside?.setLook(look,focus&&{x:focus.x,y:0,z:focus.z},snow.amount);if(lights.setLook(look))lamps.setLitTrees(lights.selectTrees(drawnTrees,treeFocus));
  if(focus){selectTrees(focus);land?.update(focus);trains?.update(time,focus);if(animals){animals.winter=look==='winter'||look==='christmas';animals.update(time,focus,vehicleSpeedMps,localUp);}}placeSnow(look,focus);land?.setLook(look,time,wetness,dryHere);cards?.setLook(look,time);
  // Road paint holds glass beads that send light back to the driver, so it stays readable at night (less so when wet).
  const sunlight=scene.getLightByName('sun')?.intensity??1,glow=0*sunlight*(1-.6*wetness);
  white.emissiveColor.set(.04+.38*glow,.04+.38*glow,.035+.35*glow);yellow.emissiveColor.set(.42*glow,.3*glow,.06*glow);
  const wetSpecular=.12*wetness;asphaltSurface.minimumMaterial.specularColor.setAll(wetSpecular);
 },dispose:()=>{for(const installation of [...streamedInstallations.values()])installation.dispose();forest.dispose();lamps.dispose();hillside?.dispose();lights.dispose();land?.dispose();cards?.dispose();trains?.dispose();animals?.dispose();parked?.dispose();things?.dispose();disposeStations();signAtlas.dispose();root.dispose(false);materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());scanned.forEach(surface=>surface.dispose());}};
}
