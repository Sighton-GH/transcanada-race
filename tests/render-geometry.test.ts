import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { createCarVisual } from '../src/render/car';
import { createRoadVehicleVisual } from '../src/render/road-vehicles';
import { batchRigMeshes, partitionSurface, visualIndices } from '../src/render/mesh-geometry';
import { VEHICLES, createVehicleState } from '../src/vehicles';
import { NPC_VEHICLES } from '../src/vehicles/npc-definitions';
import { WHEEL_IDS, type VehicleDefinition } from '../src/vehicles/types';
import { buildGroundGeometry } from '../src/world/ground-surface';
import { buildRoadGeometry } from '../src/world/road-surface';
import { TerrainGrid, type TerrainPackage } from '../src/world/terrain';
import { WorldRoute, type RoutePackage, type WorldManifest } from '../src/world/route';

// Observe the real helper, without replacing any model, mesh or matrix operation.
// Only the dashboard's 2D canvas is stubbed: this suite does not assess pixels/GPU.
const batching = vi.hoisted(() => ({ observe: undefined as undefined | ((phase: 'before' | 'after', meshes: Mesh[], protectedMeshes: ReadonlySet<Mesh>) => void) }));
vi.mock('../src/render/mesh-geometry', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/render/mesh-geometry')>();
  return { ...actual, batchRigMeshes(meshes: Mesh[], protectedMeshes: ReadonlySet<Mesh> = new Set()) {
    batching.observe?.('before', meshes, protectedMeshes);
    actual.batchRigMeshes(meshes, protectedMeshes);
    batching.observe?.('after', meshes, protectedMeshes);
  } };
});

const audit: Record<string, unknown> = {
  scope: 'Actual packaged development excerpt and authored Babylon model geometry. NullEngine only; no GPU pixels, visual quality, frame rate, full-route, or release acceptance claim.',
  fixtures: { players: VEHICLES.length, ordinaryVehicles: NPC_VEHICLES.length, detailedPlayerDashboardCanvas: '2D drawing calls stubbed; all geometry and transforms real Babylon' },
  surfaces: [], vehicles: [],
};
const resources: { engine: NullEngine; scene: Scene }[] = [];
function sceneFixture() {
  const engine = new NullEngine({ renderWidth: 128, renderHeight: 128, textureSize: 128, deterministicLockstep: true, lockstepMaxSteps: 4 });
  const context = { fillStyle: '', font: '', fillRect() {}, fillText() {}, clearRect() {} };
  engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
  const scene = new Scene(engine); resources.push({ engine, scene }); return scene;
}
afterEach(() => { batching.observe = undefined; for (const { scene, engine } of resources.splice(0)) { scene.dispose(); engine.dispose(); } });
afterAll(() => {
  if (process.env.TCR_WRITE_RENDER_GEOMETRY !== '1') return;
  const files = ['src/render/mesh-geometry.ts', 'src/render/car.ts', 'src/render/road-vehicles.ts', 'src/world/road-surface.ts', 'src/world/terrain-surface.ts', 'src/world/ground-surface.ts', 'tests/render-geometry.test.ts'];
  audit.sourceSha256 = Object.fromEntries(files.map(file => [file, createHash('sha256').update(readFileSync(file)).digest('hex')]));
  audit.generatedAt = new Date().toISOString(); audit.babylonVersion = NullEngine.Version;
  mkdirSync('evidence', { recursive: true }); writeFileSync('evidence/render-geometry-audit.json', JSON.stringify(audit, null, 2) + '\n');
});

function worldMatrix(mesh: TransformNode): Matrix { if (mesh.parent instanceof TransformNode) worldMatrix(mesh.parent); return mesh.computeWorldMatrix(true); }
interface GroupGeometry { parent: TransformNode; triangles: number[]; sourceMeshes: number; }
function rigSnapshot(meshes: Mesh[], protectedMeshes: ReadonlySet<Mesh>) {
  const groups = new Map<string, GroupGeometry>();
  for (const mesh of meshes) {
    expect(mesh.parent).toBeInstanceOf(TransformNode); expect(mesh.material).not.toBeNull();
    const parent = mesh.parent as TransformNode;
    const key = protectedMeshes.has(mesh) ? `protected:${mesh.uniqueId}` : `${parent.uniqueId}:${mesh.material!.uniqueId}`;
    const group = groups.get(key) ?? { parent, triangles: [], sourceMeshes: 0 }; groups.set(key, group); group.sourceMeshes++;
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!, indices = mesh.getIndices()!;
    // Compare in the owning rig node's space, preserving per-triangle ordering.
    // A duplicated mount translation is visible even when the whole rig is at zero.
    const transform = worldMatrix(mesh).multiply(worldMatrix(parent).clone().invert());
    for (const index of indices) {
      const point = Vector3.TransformCoordinates(Vector3.FromArray(positions, index * 3), transform);
      group.triangles.push(point.x, point.y, point.z);
    }
  }
  return groups;
}
function compareRig(before: Map<string, GroupGeometry>, after: Map<string, GroupGeometry>): number {
  expect([...after.keys()].sort()).toEqual([...before.keys()].sort()); let maxErrorM = 0;
  for (const [key, source] of before) {
    const actual = after.get(key)!; expect(actual.triangles.length, `Dropped/duplicated triangles in ${key}`).toBe(source.triangles.length);
    for (let i = 0; i < source.triangles.length; i++) maxErrorM = Math.max(maxErrorM, Math.abs(actual.triangles[i]! - source.triangles[i]!));
  }
  expect(maxErrorM, 'Batching changed original vertex positions in the owning rig node').toBeLessThan(.00005);
  return maxErrorM;
}
function meshBounds(meshes: Mesh[]) {
  const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const mesh of meshes) {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!; const matrix = worldMatrix(mesh);
    for (let i = 0; i < positions.length; i += 3) { const p = Vector3.TransformCoordinates(Vector3.FromArray(positions, i), matrix); min.minimizeInPlace(p); max.maximizeInPlace(p); }
  }
  return { min, max, size: max.subtract(min) };
}
function bodyWinding(mesh: Mesh, def: VehicleDefinition, ordinary = false) {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!, indices = mesh.getIndices()!,uvs=mesh.getVerticesData(VertexBuffer.UVKind);
  let frontFaces = 0, rearFaces = 0, upperFaces = 0, sideFaces = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = Vector3.FromArray(positions, indices[i]! * 3), b = Vector3.FromArray(positions, indices[i + 1]! * 3), c = Vector3.FromArray(positions, indices[i + 2]! * 3);
    // Babylon left-handed visible normal, deliberately opposite to Rapier's winding.
    const normal = Vector3.Cross(c.subtract(a), b.subtract(a)); if (normal.lengthSquared() < 1e-16) continue; normal.normalize();
    // The new rounded nose/tail caps are no longer flat z planes. Their
    // authored longitudinal UV endpoints identify the actual terminal faces.
    const terminal=ordinary?0:[0,1,2].every(offset=>Math.abs(uvs![indices[i+offset]!*2+1]!-1)<1e-7)?1:[0,1,2].every(offset=>Math.abs(uvs![indices[i+offset]!*2+1]!)<1e-7)?-1:0;
    const front=ordinary?[a,b,c].every(p=>Math.abs(p.z-def.lengthM/2)<.00001):terminal===1,rear=ordinary?[a,b,c].every(p=>Math.abs(p.z+def.lengthM/2)<.00001):terminal===-1;
    if(front){expect(normal.z).toBeGreaterThan(ordinary?.99:.5);frontFaces++;}if(rear){expect(normal.z).toBeLessThan(ordinary?-.99:-.5);rearFaces++;}
    if (!front&&!rear&&Math.max(a.z,b.z,c.z)-Math.min(a.z,b.z,c.z)>.00001 && (ordinary?Math.min(a.x,b.x,c.x)<0&&Math.max(a.x,b.x,c.x)>0:[a,b,c].every(p=>Math.abs(p.x)<def.widthM*.35)) && [a,b,c].every(p=>p.y+def.cogHeightM>def.heightM*.4)) { expect(normal.y).toBeGreaterThan(.1); upperFaces++; }
    if ([a,b,c].every(p=>p.x>def.widthM*.43) && (ordinary || Math.max(a.y,b.y,c.y)-Math.min(a.y,b.y,c.y)>2*(Math.max(a.x,b.x,c.x)-Math.min(a.x,b.x,c.x)))) { expect(normal.x).toBeGreaterThan(0); sideFaces++; }
    if ([a,b,c].every(p=>p.x< -def.widthM*.43) && (ordinary || Math.max(a.y,b.y,c.y)-Math.min(a.y,b.y,c.y)>2*(Math.max(a.x,b.x,c.x)-Math.min(a.x,b.x,c.x)))) { expect(normal.x).toBeLessThan(0); sideFaces++; }
  }
  expect(frontFaces).toBeGreaterThan(0); expect(rearFaces).toBeGreaterThan(0); expect(upperFaces).toBeGreaterThan(0); expect(sideFaces).toBeGreaterThan(0);
  return { frontFaces, rearFaces, upperFaces, sideFaces };
}
function cabinWinding(mesh:Mesh,def:VehicleDefinition,ordinary:boolean) {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!, indices = mesh.getIndices()!;
  if(!ordinary){
    let faces=0;const inside=new Vector3(0,def.heightM*.75-def.cogHeightM,-def.lengthM*.025);
    for(let i=0;i<indices.length;i+=3){const a=Vector3.FromArray(positions,indices[i]!*3),b=Vector3.FromArray(positions,indices[i+1]!*3),c=Vector3.FromArray(positions,indices[i+2]!*3),normal=Vector3.Cross(c.subtract(a),b.subtract(a));expect(normal.lengthSquared()).toBeGreaterThan(1e-15);normal.normalize();expect(Vector3.Dot(normal,a.add(b).add(c).scale(1/3).subtract(inside))).toBeGreaterThan(0);faces++;}expect(faces).toBeGreaterThan(60);return;
  }
  let roof = 0, sides = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const points = [0, 1, 2].map(j => Vector3.FromArray(positions, indices[i + j]! * 3)), [a, b, c] = points;
    const normal = Vector3.Cross(c!.subtract(a!), b!.subtract(a!)).normalize();
    if (points.every(p => Math.abs(p.y - a!.y) < .000001)) { expect(normal.y).toBeGreaterThan(.99); roof++; }
    if (points.every(p => p.x > 0)) { expect(normal.x).toBeGreaterThan(.1); sides++; }
    if (points.every(p => p.x < 0)) { expect(normal.x).toBeLessThan(-.1); sides++; }
  }
  expect(roof).toBe(2); expect(sides).toBeGreaterThanOrEqual(4);
}

describe('actual Babylon render geometry', () => {
  it('reverses renderer winding without mutating the physical surface', () => {
    const source = new Uint32Array([0, 2, 1, 1, 2, 3]), copy = source.slice();
    const positions = [0, 0, 0, 4, 0, 0, 0, 0, 4, 4, 0, 4], physicalNormals: number[] = [], visualNormals: number[] = [];
    VertexData.ComputeNormals(positions, [...source], physicalNormals); VertexData.ComputeNormals(positions, visualIndices(source), visualNormals);
    expect(physicalNormals.filter((_, i) => i % 3 === 1)).toEqual([-1, -1, -1, -1]);
    expect(visualNormals.filter((_, i) => i % 3 === 1)).toEqual([1, 1, 1, 1]); expect(source).toEqual(copy);
  });

  it('faces heightfields upward for northward rows, southward rows and mixed source winding', () => {
    const positions = [0, 0, 0, 4, 1, 0, 0, 2, 4, 4, 4, 4], uvs = [0, 0, 1, 0, 0, 1, 1, 1];
    for (const indices of [[0, 2, 1, 1, 2, 3], [0, 1, 2, 1, 3, 2], [0, 2, 1, 1, 3, 2]]) {
      const before = [...indices]; const parts = partitionSurface(positions, indices, uvs, [], 3);
      expect(parts.reduce((sum, part) => sum + part.indices.length / 3, 0)).toBe(2);
      for (const part of parts) {
        for (let i = 0; i < part.normals.length; i += 3) expect(part.normals[i + 1]).toBeGreaterThan(0);
        for (let i = 0; i < part.indices.length; i += 3) {
          const [a, b, c] = part.indices.slice(i, i + 3).map(v => Vector3.FromArray(part.positions, v * 3));
          expect(Vector3.Cross(c!.subtract(a!), b!.subtract(a!)).y).toBeGreaterThan(0);
        }
      }
      expect(indices).toEqual(before);
    }
  });

  it('gives coincident source vertices one coherent normal across authored and partition boundaries', () => {
    // Two independently indexed adjacent source cells; vertex 3 duplicates 1,
    // and vertex 4 duplicates 2. Different slopes expose index-only averaging.
    const positions = [0, 0, 0, 4, 0, 0, 0, 0, 4, 4, 0, 0, 0, 0, 4, 4, 3, 4];
    const indices = [0, 2, 1, 3, 4, 5], uvs = [0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1];
    const parts = partitionSurface(positions, indices, uvs, [], 2);
    expect(partitionSurface(Float32Array.from(positions), Uint32Array.from(indices), uvs, [], 2)).toEqual(parts);
    const normals = new Map<string, number[]>(); let shared = 0;
    for (const part of parts) for (let i = 0; i < part.positions.length; i += 3) {
      const key = part.positions.slice(i, i + 3).join(','), normal = part.normals.slice(i, i + 3), prior = normals.get(key);
      if (prior) { expect(normal).toEqual(prior); shared++; } else normals.set(key, normal);
    }
    expect(shared).toBe(2);
  });

  it('preserves every actual road, shoulder and terrain triangle and vertex attribute across culling partitions', () => {
    const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
    const route = new WorldRoute(JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage);
    const terrainGrid = new TerrainGrid(JSON.parse(readFileSync(`public${manifest.terrain!.url}`, 'utf8')) as TerrainPackage);
    const road = buildRoadGeometry(route), ground = buildGroundGeometry(terrainGrid, road.samples);
    audit.packages = { route: manifest.route, terrain: manifest.terrain };
    for (const [name, geometry] of [['road', road], ['shoulder', ground.shoulder], ['terrain', ground.terrain]] as const) {
      const { positions, indices, uvs } = geometry, colors = 'colors' in geometry ? geometry.colors : [];
      const beforeHash = createHash('sha256').update(JSON.stringify(geometry)).digest('hex');
      const partitions = partitionSurface(positions, indices, uvs, colors);
      const vertexIds = new Map<string, number[]>(), sourceTriangles = new Map<string, number>();
      for (let i = 0; i < positions.length / 3; i++) { const key = positions.slice(i * 3, i * 3 + 3).join(','); const ids = vertexIds.get(key) ?? []; ids.push(i); vertexIds.set(key, ids); }
      const pointKey = (data: readonly number[], vertex: number) => data.slice(vertex * 3, vertex * 3 + 3).join(',');
      // Only orientation may change. Full coordinate triples, including height,
      // remain exact and triangle multiplicity must match the collision source.
      const triangleKey = (data: readonly number[], a: number, b: number, c: number) => [pointKey(data, a), pointKey(data, b), pointKey(data, c)].sort().join('|');
      for (let i = 0; i < indices.length; i += 3) { const key = triangleKey(positions, indices[i]!, indices[i + 2]!, indices[i + 1]!); sourceTriangles.set(key, (sourceTriangles.get(key) ?? 0) + 1); }
      let triangleCount = 0, minNormalY = Infinity, repeatedPartitionVertices = 0, maxCoincidentNormalAngleDeg = 0;
      const seenNormals = new Map<string, number[]>();
      for (const partition of partitions) {
        expect(partition.positions.length).toBe(partition.normals.length); expect(partition.uvs.length).toBe(partition.positions.length / 3 * 2);
        if (colors.length) expect(partition.colors.length).toBe(partition.positions.length / 3 * 4);
        for (let vertex = 0; vertex < partition.positions.length / 3; vertex++) {
          const key = pointKey(partition.positions, vertex), ids = vertexIds.get(key); expect(ids).toBeDefined();
          const renderedNormal = partition.normals.slice(vertex * 3, vertex * 3 + 3);
          const matchingId = ids!.find(id => [0, 1].every(axis => uvs[id * 2 + axis] === partition.uvs[vertex * 2 + axis]) && (!colors.length || [0, 1, 2, 3].every(axis => colors[id * 4 + axis] === partition.colors[vertex * 4 + axis])));
          expect(matchingId, 'Partition changed source UV or vertex colour').toBeDefined();
          expect(Math.abs(Math.hypot(...renderedNormal) - 1)).toBeLessThan(.00001);
          expect(partition.uvs.slice(vertex * 2, vertex * 2 + 2)).toEqual(uvs.slice(matchingId! * 2, matchingId! * 2 + 2));
          if (colors.length) expect(partition.colors.slice(vertex * 4, vertex * 4 + 4)).toEqual(colors.slice(matchingId! * 4, matchingId! * 4 + 4));
          minNormalY = Math.min(minNormalY, renderedNormal[1]!);
          const old = seenNormals.get(key); if (old) {
            repeatedPartitionVertices++;
            const dot = old.reduce((sum, v, axis) => sum + v * renderedNormal[axis]!, 0);
            maxCoincidentNormalAngleDeg = Math.max(maxCoincidentNormalAngleDeg, Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI);
          } else seenNormals.set(key, renderedNormal);
        }
        for (let i = 0; i < partition.indices.length; i += 3) {
          const key = triangleKey(partition.positions, partition.indices[i]!, partition.indices[i + 1]!, partition.indices[i + 2]!);
          const count = sourceTriangles.get(key) ?? 0; expect(count, 'Added/duplicated/moved source triangle').toBeGreaterThan(0); sourceTriangles.set(key, count - 1); triangleCount++;
          const [a, b, c] = partition.indices.slice(i, i + 3).map(v => Vector3.FromArray(partition.positions, v * 3));
          expect(Vector3.Cross(c!.subtract(a!), b!.subtract(a!)).y, `${name} has a downward or degenerate rendered triangle`).toBeGreaterThan(0);
        }
      }
      expect(triangleCount).toBe(indices.length / 3); expect([...sourceTriangles.values()].every(count => count === 0)).toBe(true);
      let upwardFaces = 0, downwardFaces = 0; const downwardExamples: unknown[] = [];
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
        const normalY = (positions[b + 2]! - positions[a + 2]!) * (positions[c]! - positions[a]!) - (positions[b]! - positions[a]!) * (positions[c + 2]! - positions[a + 2]!);
        if (normalY > 0) upwardFaces++; else { downwardFaces++; if (downwardExamples.length < 3) downwardExamples.push({ index: i / 3, sourceIndices: indices.slice(i, i + 3), points: [a, b, c].map(v => positions.slice(v, v + 3)) }); }
      }
      (audit.surfaces as unknown[]).push({ name, triangles: triangleCount, partitions: partitions.length, minNormalY, repeatedPartitionVertices, maxCoincidentNormalAngleDeg,
        sourceBuffersUnmodified: true, exactTrianglesPreserved: true, sourceMathematicalUpwardFaces: upwardFaces, sourceMathematicalDownwardFaces: downwardFaces,
        renderedUpwardFaces: triangleCount, renderedDownwardOrDegenerateFaces: 0, sourceDownwardExamples: downwardExamples });
      expect(minNormalY, `${name} is facing away from the sky`).toBeGreaterThan(0);
      expect(repeatedPartitionVertices).toBeGreaterThan(0);
      expect(createHash('sha256').update(JSON.stringify(geometry)).digest('hex')).toBe(beforeHash);
      expect(maxCoincidentNormalAngleDeg, `${name} coincident vertices produce a lighting seam`).toBeLessThan(.001);
    }
  }, 60_000);

  it('preserves geometry under nonzero translated/rotated rig parents, with distinct materials and protected meshes', () => {
    const scene = sceneFixture(), root = new TransformNode('root', scene); root.position.set(17, -4, 31); root.rotationQuaternion = Quaternion.RotationYawPitchRoll(.7, .15, -.2); root.scaling.setAll(1.3);
    const steer = new TransformNode('steer', scene); steer.parent = root; steer.position.set(-.85, -.1, 1.7); steer.rotation.y = .35;
    const spin = new TransformNode('spin', scene); spin.parent = steer; spin.rotation.x = 1.1;
    const metal = new PBRMaterial('metal', scene), rubber = new PBRMaterial('rubber', scene), meshes: Mesh[] = [];
    for (let i = 0; i < 7; i++) { const mesh = MeshBuilder.CreateBox(`part-${i}`, { width: .09, height: .25, depth: .13 }, scene); mesh.parent = i === 6 ? steer : spin; mesh.material = i === 5 ? rubber : metal; mesh.position.set(.15, i * .03, i * -.07); mesh.rotation.z = i * .21; meshes.push(mesh); }
    const protectedMeshes = new Set([meshes[4]!]), protectedMesh = meshes[4]!;
    const before = rigSnapshot(meshes, protectedMeshes); batchRigMeshes(meshes, protectedMeshes); const maxErrorM = compareRig(before, rigSnapshot(meshes, protectedMeshes));
    expect(meshes).toContain(protectedMesh); expect(protectedMesh.isDisposed()).toBe(false); expect(meshes.length).toBe(4);
    audit.nonIdentityRig = { maxVertexErrorM: maxErrorM, protectedRetained: true, distinctParentsAndMaterialsRetained: true };
  });

  for (const [def, detailed] of VEHICLES.flatMap(def => [[def, true], [def, false]] as const)) {
    it(`${def.id} ${detailed ? 'detailed' : 'distance'} model preserves outward body/glazing, dimensions, wheel transforms, paint and brakes`, () => {
      auditVehicle(def, detailed);
    });
  }
  // The motorcycle has no closed cabin or four wheels to audit: tests/police-motorcycle.test.ts measures it.
  for (const def of NPC_VEHICLES.filter(def => def.bodyStyle !== 'motorcycle')) it(`${def.id} preserves its ordinary vehicle proportions, rig, controls and emergency state`, () => { auditVehicle(def, false, true); });
});

function auditVehicle(def: VehicleDefinition, detailed: boolean, ordinary = false) {
  const scene = sceneFixture(); let before!: Map<string, GroupGeometry>, after!: Map<string, GroupGeometry>, authoredCount = 0, winding: unknown;
  batching.observe = (phase, meshes, protectedMeshes) => {
    if (phase === 'before') {
      before = rigSnapshot(meshes, protectedMeshes); authoredCount = meshes.length;
      const body = meshes.find(mesh => mesh.name === (ordinary ? 'ordinary-formed-panels' : 'sculpted-body'));
      if (body) winding = bodyWinding(body,def,ordinary);
      const cabin = meshes.find(mesh => mesh.name === (ordinary ? 'ordinary-window-surfaces' : 'swept-glazing')); expect(cabin).toBeDefined(); cabinWinding(cabin!,def,ordinary);
    } else after = rigSnapshot(meshes, protectedMeshes);
  };
  const visual = ordinary ? createRoadVehicleVisual(scene, def) : createCarVisual(scene, def, detailed);
  batching.observe = undefined;
  const maxVertexErrorM = compareRig(before, after), bounds = meshBounds(visual.meshes), state = createVehicleState(def);
  expect(visual.meshes.length).toBeLessThan(authoredCount); expect(visual.wheels.length).toBe(4);
  expect(bounds.size.x).toBeGreaterThan(def.widthM * .98); expect(bounds.size.x).toBeLessThan(def.widthM * 1.35);
  expect(bounds.size.z).toBeGreaterThanOrEqual(def.lengthM - .001); expect(bounds.size.z).toBeLessThan(def.lengthM + .2);
  expect(bounds.min.y + def.cogHeightM).toBeCloseTo(0, 4);
  expect(bounds.max.y + def.cogHeightM).toBeGreaterThan(def.heightM * .95);
  expect(bounds.max.y + def.cogHeightM).toBeLessThan(def.heightM + (def.emergencyRole === 'police' ? .36 : .12));
  const ids = visual.wheels.flatMap(wheel => [wheel.steer.uniqueId, wheel.spin.uniqueId]);
  const sceneCounts = { meshes: scene.meshes.length, nodes: scene.transformNodes.length, materials: scene.materials.length };
  state.steeringAngleRad = .28; state.cosmetics.paint = '#235fc8'; state.speedMps = 35;
  for (const [i, id] of WHEEL_IDS.entries()) { state.wheels[id].compressionM += (i - 1.5) * .014; state.wheels[id].angleRad = .8 + i * .63; }
  visual.root.position.set(130, 6, -70); visual.root.rotationQuaternion = Quaternion.RotationYawPitchRoll(.7, -.12, .09);
  for (let i = 0; i < 20; i++) visual.update(state, true);
  expect(visual.paint.albedoColor.asArray()).toEqual(Color3.FromHexString(state.cosmetics.paint).asArray()); expect(visual.lamps.emissiveColor.r).toBe(2);
  for (const [i, wheel] of visual.wheels.entries()) {
    const front = i < 2, side = i % 2 ? 1 : -1, ws = state.wheels[WHEEL_IDS[i]!]!;
    const compression = def.massKg * 9.80665 * (front ? def.frontWeightFraction : 1 - def.frontWeightFraction) / (2 * def.springRateNPerM);
    expect(wheel.steer.parent).toBe(visual.root); expect(wheel.spin.parent).toBe(wheel.steer);
    const mount = new Vector3(side * def.trackM / 2, def.wheelRadiusM - def.cogHeightM + ws.compressionM - compression, def.wheelbaseM * (front ? 1 - def.frontWeightFraction : -def.frontWeightFraction));
    expect(Vector3.Distance(wheel.steer.position, mount)).toBeLessThan(1e-10);
    expect(wheel.steer.rotation.y).toBe(front ? state.steeringAngleRad : 0); expect(wheel.spin.rotation.x).toBe(ws.angleRad);
    const expectedWorld = Vector3.TransformCoordinates(mount, worldMatrix(visual.root));
    expect(Vector3.Distance(worldMatrix(wheel.spin).getTranslation(), expectedWorld)).toBeLessThan(.00003);
    const rubber = visual.meshes.filter(mesh => mesh.parent === wheel.spin && /rubber|tires/.test(mesh.material!.name)); expect(rubber.length).toBe(1);
    const inverse = worldMatrix(wheel.spin).clone().invert(); let maxRadiusError=0,wheelVertexCount=0,maxRadius=0,minRadius=Infinity;
    for (const mesh of rubber) { const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!, transform = worldMatrix(mesh).multiply(inverse);
      for (let p = 0; p < positions.length; p += 3) { const local = Vector3.TransformCoordinates(Vector3.FromArray(positions, p), transform), radius = Math.hypot(local.y, local.z);
        if(radius>.001){maxRadius=Math.max(maxRadius,radius);minRadius=Math.min(minRadius,radius);maxRadiusError=Math.max(maxRadiusError,Math.abs(radius-def.wheelRadiusM));}wheelVertexCount++; }
    }
    expect(wheelVertexCount).toBeGreaterThan(0);if(ordinary)expect(maxRadiusError,'Tire geometry no longer rotates about its physical axle').toBeLessThan(.00003);else{expect(Math.abs(maxRadius-def.wheelRadiusM),'Rounded tire exceeded its physical radius beyond world-matrix roundoff').toBeLessThan(.00003);expect(minRadius,'Rounded tire bead became a filled disc').toBeGreaterThan(def.wheelRadiusM*.70);}
  }
  visual.update(state, false); expect(visual.lamps.emissiveColor.r).toBeLessThan(1);
  const priorBody=ordinary?[]:[...visual.meshes.find(mesh=>mesh.name==='sculpted-body')!.getVerticesData(VertexBuffer.PositionKind)!];
  state.damage.body=.5;visual.update(state,true);
  if (ordinary) expect(scene.transformNodes.find(node => node.name === 'coachwork')!.scaling.y).toBe(.96);
  else{const changedBody=visual.meshes.find(mesh=>mesh.name==='sculpted-body')!;expect(changedBody.scaling.y).toBe(1);const changed=changedBody.getVerticesData(VertexBuffer.PositionKind)!,difference=Math.max(...changed.map((n,i)=>Math.abs(n-priorBody[i]!)));expect(difference).toBeGreaterThan(.01);expect(difference).toBeLessThan(.04);}
  if (def.emergencyRole === 'police') {
    const blue = visual.meshes.find(mesh => mesh.name === 'waypoint-blue-lamp')!.material as PBRMaterial;
    const red = visual.meshes.find(mesh => mesh.name === 'waypoint-red-lamp')!.material as PBRMaterial;
    visual.setEmergency!(true, 0, false); expect(blue.emissiveColor.b).toBeGreaterThan(0); expect(red.emissiveColor.r).toBe(0);
    visual.setEmergency!(true, .21, false); expect(blue.emissiveColor.b).toBe(0); expect(red.emissiveColor.r).toBeGreaterThan(0);
    visual.setEmergency!(true, 1.1, true); expect(blue.emissiveColor.b).toBeGreaterThan(0); expect(red.emissiveColor.r).toBeGreaterThan(0);
    visual.setEmergency!(false, 1.1, true); expect(blue.emissiveColor.b).toBe(0); expect(red.emissiveColor.r).toBe(0);
  }
  expect(visual.wheels.flatMap(wheel => [wheel.steer.uniqueId, wheel.spin.uniqueId])).toEqual(ids);
  expect({ meshes: scene.meshes.length, nodes: scene.transformNodes.length, materials: scene.materials.length }).toEqual(sceneCounts);
  (audit.vehicles as unknown[]).push({ id: def.id, detailed, bodyStyle: def.bodyStyle ?? 'hypercar', authoredMeshes: authoredCount, batchedMeshes: visual.meshes.length,
    triangles: [...after.values()].reduce((sum, group) => sum + group.triangles.length / 9, 0), maxVertexErrorM,
    dimensionsIncludingProtrusionsM: { width: bounds.size.x, height: bounds.size.y, length: bounds.size.z }, winding, physicalWheelNodesStable: true, paintBrakeDamageUpdates: true });
  visual.dispose(); expect(scene.meshes).toHaveLength(0); expect(scene.transformNodes).toHaveLength(0);
}
