import {trials as pack} from '../trials/pack-6';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Observer } from '@babylonjs/core/Misc/observable';
import type { Scene } from '@babylonjs/core/scene';
import type { CarMirrorSurface } from './car';
import { beyondDrawRange } from './draw-candidates';
import { mirrorTrees } from './look/forest';

const MIN_RESOLUTION = 16;
const MAX_RESOLUTION = 1024;
const INITIAL_RESOLUTION = 64;
/** Picture sizes go in steps, so that a mirror that moves a little on the screen keeps its texture. */
const RESOLUTION_STEP = 32;
/** A little more than the mirror itself is drawn, for the blur of its glass and the texture's edge. */
const MARGIN = 1.06;
/** Where depth is reversed floating point a mirror sees as far as the sky dome and the distant land. */
const FAR_M = 180_000;
const MIN_VECTOR_LENGTH_SQUARED = 1e-12;

/**
 * How much light a mirror throws back. At night it dims, as a car's own do: the lamps of a car behind would fill it with white
 * for an eye that has opened to the dark. `exposure` is the picture's (exposure.ts), about 1 by day and up to 9.5 at night.
 */
export function mirrorDimming(exposure: number): number {
  return Number.isFinite(exposure) ? Math.min(1, 3.4 / Math.max(.1, exposure)) : 1;
}

type ReflectionMaterial = Material & { reflectionTexture: BaseTexture | null };

/** A frame longer than this shows no picture of the frame before in a mirror, milliseconds. */
const REUSE_UNDER_MS = 100;

/**
 * The panes see different parts of the road, but use the same driver's camera
 * for LOD. Check availability and update world bounds just once for that camera
 * in a scene render. Explicit texture renders (including readiness probes) may
 * move an object without advancing the frame and always rebuild the list.
 */
class MirrorCandidates {
  private readonly ready: AbstractMesh[] = [];
  private frame = -1;
  private camera: Camera | null = null;

  collect(source: readonly AbstractMesh[], length: number, scene: Scene, camera: Camera | null): AbstractMesh[] {
    const frame = scene.getFrameId(), ready = this.ready;
    if (camera && camera === this.camera && frame === this.frame) return ready;
    this.frame = frame;
    this.camera = camera;
    ready.length = 0;
    for (let i = 0; i < length; i++) {
      const mesh = source[i];
      if (!mesh || mesh.isBlocked || (!mesh.isVisible && !mesh.alwaysSelectAsActiveMesh) || !mesh.isEnabled() || !mesh.subMeshes?.length) continue;
      // Shapes that only cast a shadow (the trees' in look/forest.ts) have no visibility. The scene leaves them out by that, and a list of our own must too.
      if (!(mesh.visibility > 0)) continue;
      if (!mesh.infiniteDistance && !mesh.alwaysSelectAsActiveMesh) {
        // The scene tests LOD before the forward frustum. A visit this frame
        // already refreshed the transform even for a car behind the driver.
        const lod = camera && mesh._internalAbstractMeshDataInfo._currentLOD.get(camera);
        if (lod && lod[1] === frame) {
          if (!lod[0]) continue;
        } else {
          // Far-layer meshes and off-screen frozen tiles can miss that visit.
          if (!mesh.isWorldMatrixFrozen) mesh.computeWorldMatrix();
          if (camera && beyondDrawRange(mesh, camera)) continue;
        }
      }
      ready.push(mesh);
    }
    return ready;
  }
}

class EyeMirrorTexture extends MirrorTexture {
  private readonly eye = Vector3.Zero();
  private readonly eyeDelta = Vector3.Zero();
  private readonly eyeDeltaInView = Vector3.Zero();
  private readonly mirroredEye = Vector3.Zero();
  private readonly viewMatrix = Matrix.Zero();
  private readonly reflectionMatrix = Matrix.Zero();
  private readonly reflectedViewMatrix = Matrix.Zero();
  private admitted = false;
  requested = false;
  defer = false;
  reuseFrames=1;
  private drawnFrame = -2;
  private drawnCamera: Camera | null = null;
  private readonly drawnView = Matrix.Identity();
  private screenWidth = 0;
  private screenHeight = 0;
  smallSide = false;

  invalidate(): void {
    this.drawnFrame = -2;
    this.drawnCamera = null;
  }
  private readonly drawnEye = Vector3.Zero();
  private readonly drawnNormal = Vector3.Zero();
  private shadowsOutside = true;
  private readonly visibleMeshes: AbstractMesh[] = [];
  /** The part of the screen (-1 to 1) this mirror covers: all of its picture is spent on that part. */
  private readonly crop = { left: -1, right: 1, bottom: -1, top: 1 };
  private readonly cropMatrix = Matrix.Identity();
  private readonly projection = Matrix.Zero();
  private readonly lookup = Matrix.Zero();
  private readonly toTexture = Matrix.FromValues(.5, 0, 0, 0, 0, -.5, 0, 0, 0, 0, 0, 0, .5, .5, 1, 1);
  private readonly corner = Vector3.Zero();

  constructor(name: string, scene: Scene, private readonly surface: AbstractMesh, shared: MirrorCandidates) {
    // Half-float: the picture is linear light where the film look is applied afterwards, and 8 bits would band in the dark.
    super(name, { width: INITIAL_RESOLUTION, height: INITIAL_RESOLUTION }, scene, true, scene.getEngine().getCaps().textureHalfFloatRender ? Constants.TEXTURETYPE_HALF_FLOAT : Constants.TEXTURETYPE_UNSIGNED_BYTE);
    this.samples = Math.min(4, scene.getEngine().getCaps().maxMSAASamples || 1);
    this.onBeforeRenderObservable.add(() => this.applyDrivingEye());
    // The sun's shadow maps are laid out along the driver's own view, not the mirror's. And with the mirror's cutting plane they ask for more
    // than a WebGPU card may pass from the corners of a triangle to its pixels (16 values), which leaves the mirror black.
    // Babylon keeps defines per render pass. Its public setter invalidates every
    // material across all passes, even though only this target excludes shadows.
    this.onBeforeRenderObservable.add(() => { this.shadowsOutside = scene.shadowsEnabled; scene['_shadowsEnabled'] = false; });
    this.onAfterRenderObservable.add(() => { scene['_shadowsEnabled'] = this.shadowsOutside; });
    this.getCustomRenderList = (_pass, candidates, length) => {
      const visible = this.visibleMeshes;
      visible.length = 0;
      // An explicit Babylon render list bypasses scene frustum culling.
      const planes = scene.frustumPlanes;
      const camera = scene._isInIntermediateRendering() ? this.cameraForLOD ?? scene.activeCamera : null;
      if (!candidates) return visible;
      const ready = shared.collect(candidates, length, scene, camera);
      // Bound a sphere's diameter in mirror texels. For a visible point, |x/w|
      // and |y/w| are at most one. Across the sphere the numerator can change
      // by 2r times the projection scale plus the off-axis crop, and w by 2r.
      const p = this.projection.m, view = this.reflectedViewMatrix.m;
      const scale = Math.max(
        this.getRenderWidth() * (Math.abs(p[0]!) + Math.abs(p[8]!) + 1),
        this.getRenderHeight() * (Math.abs(p[5]!) + Math.abs(p[9]!) + 1),
      );
      for (let index = 0; index < ready.length; index++) {
        const source = ready[index]!;
        // A tree behind the driver can be the only visible instance of its
        // species here. Ask for this crop before applying forward visibility.
        const mesh = planes && source.alwaysSelectAsActiveMesh ? mirrorTrees(source, this, this.mirroredEye, planes) : source;
        if (!mesh?.isVisible) continue;
        if (!mesh.infiniteDistance && !mesh.alwaysSelectAsActiveMesh) {
          if (planes && !mesh.isInFrustum(planes)) continue;
          const bounds = mesh.getBoundingInfo();
          // Distant roadside parts such as bollards can be kilometres behind us.
          // Keep all nearby traffic, instance batches and anything even a quarter texel wide.
          if (!mesh.hasThinInstances && !mesh.hasInstances) {
            const { centerWorld: c, radiusWorld: r } = bounds.boundingSphere;
            const depth = c.x * view[2]! + c.y * view[6]! + c.z * view[10]! + view[14]!;
            if (depth - r > 1000 && depth - r > 4 * r * scale) continue;
          }
          // Only boxes centred behind the glass could lie wholly on the
          // discarded side. Keep a box as soon as any corner crosses the plane.
          const box = bounds.boundingBox, plane = this.mirrorPlane;
          if (plane.signedDistanceTo(box.centerWorld) > 1e-6) {
            let i = 0;
            while (i < 8 && plane.signedDistanceTo(box.vectorsWorld[i]!) > 1e-6) i++;
            if (i === 8) continue;
          }
        }
        visible.push(mesh);
      }
      return visible;
    };
  }

  admit(eye: Vector3): void {
    this.eye.copyFrom(eye);
    this.admitted = true;
  }

  clearAdmission(): void {
    this.admitted = false;
  }

  // A readiness probe also fires onAfterRenderObservable. Only a real render can
  // provide next frame's image, and the warm-up pass draws only sample materials.
  override render(useCameraPostProcess?: boolean, dumpForDebug?: boolean): void {
    super.render(useCameraPostProcess, dumpForDebug);
    this.drawnFrame = this.surface.alwaysSelectAsActiveMesh ? -2 : this.getScene()!.getFrameId();
    this.drawnCamera = this.getScene()!.activeCamera;
    this.drawnView.copyFrom(this.viewMatrix);
    this.drawnEye.copyFrom(this.eye);
    this.drawnNormal.copyFrom(this.mirrorPlane.normal);
  }

  override _shouldRender(): boolean {
    if (!this.admitted) return false;
    this.requested = true;
    const scene = this.getScene(), camera = scene?.activeCamera;
    // Only reuse a recent completed picture within the cadence window. Head turns,
    // camera cuts, a new texture and the discarded pipeline warm-up need fresh pixels.
    // So does a frame that took long: by then the traffic behind has visibly moved.
    if (this.defer && scene && camera && camera === this.drawnCamera && scene.getEngine().getDeltaTime() < REUSE_UNDER_MS && this.drawnFrame>=0 && this.drawnFrame<scene.getFrameId() && scene.getFrameId()-this.drawnFrame<=this.reuseFrames &&
      !this.surface.alwaysSelectAsActiveMesh && Vector3.DistanceSquared(this.eye, this.drawnEye) < 25 * 25 &&
      Vector3.Dot(this.mirrorPlane.normal, this.drawnNormal) > .9998) {
      this.setEyeView(camera);
      // A small turn can still fit the previous crop. Check orientation
      // independently of the translation caused by driving.
      const a = this.viewMatrix.m, b = this.drawnView.m;
      let turned = false;
      for (let i = 0; i < 12; i++) if (Math.abs(a[i]! - b[i]!) > 1e-6) { turned = true; break; }
      if (!turned && this.fitCrop(camera.getProjectionMatrix(), true)) return false;
    }
    return super._shouldRender();
  }

  private setEyeView(camera: Camera): void {
    this.viewMatrix.copyFrom(camera.getViewMatrix());
    this.eyeDelta.copyFrom(this.eye).subtractInPlace(camera.globalPosition);
    Vector3.TransformNormalToRef(this.eyeDelta, this.viewMatrix, this.eyeDeltaInView);
    this.viewMatrix.addTranslationFromFloats(-this.eyeDeltaInView.x, -this.eyeDeltaInView.y, -this.eyeDeltaInView.z);
  }

  private applyDrivingEye(): void {
    const scene = this.getScene();
    const camera = scene?.activeCamera;
    if (!scene || !camera) return;
    this.setEyeView(camera);
    Matrix.ReflectionToRef(this.mirrorPlane, this.reflectionMatrix);
    this.reflectionMatrix.multiplyToRef(this.viewMatrix, this.reflectedViewMatrix);
    // The scene's, not the camera's: asked for now, the camera would work it out for the shape of this texture.
    this.projection.copyFrom(scene.getProjectionMatrix());
    this.fitCrop(this.projection);
    if (scene.getEngine().useReverseDepthBuffer) {
      // Depth 1 at the near plane and 0 at FAR_M.
      const near = camera.minZ, scale = near * FAR_M / (FAR_M - near);
      this.projection.setRowFromFloats(2, this.projection.m[8]!, this.projection.m[9]!, -scale / FAR_M, this.projection.m[11]!);
      this.projection.setRowFromFloats(3, this.projection.m[12]!, this.projection.m[13]!, scale, this.projection.m[15]!);
    }
    this.projection.multiplyToRef(this.cropMatrix, this.projection);
    scene.setTransformMatrix(this.reflectedViewMatrix, this.projection);
    Vector3.TransformCoordinatesToRef(this.eye, this.reflectionMatrix, this.mirroredEye);
    scene._mirroredCameraPosition = this.mirroredEye;
    scene._forcedViewPosition = this.mirroredEye;
  }

  /** Finds the mirror on the screen. Points on the glass look the same in the mirrored view, so the same crop serves both. */
  private fitCrop(projection: Matrix, checkOnly = false): boolean {
    const crop = this.crop, world = this.surface.computeWorldMatrix(true), points = this.surface.getVerticesData(VertexBuffer.PositionKind);
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (let i = 0; points && i < points.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(points[i]!, points[i + 1]!, points[i + 2]!, world, this.corner);
      Vector3.TransformCoordinatesToRef(this.corner, this.viewMatrix, this.corner);
      // A corner beside or behind the eye has no place on the screen: the whole view it is.
      if (this.corner.z < .02) { left = bottom = -1; right = top = 1; break; }
      const x = this.corner.x * projection.m[0]! / this.corner.z, y = this.corner.y * projection.m[5]! / this.corner.z;
      left = Math.min(left, x); right = Math.max(right, x); bottom = Math.min(bottom, y); top = Math.max(top, y);
    }
    const wide = (right - left) * (MARGIN - 1) / 2, high = (top - bottom) * (MARGIN - 1) / 2;
    left = Math.max(-1, left - wide); right = Math.min(1, right + wide);
    bottom = Math.max(-1, bottom - high); top = Math.min(1, top + high);
    // Allow small shifts from the floating-point car transform. Never move the
    // lookup matrix independently of the image it addresses.
    if (checkOnly) return Math.abs(crop.left - left) < .001 && Math.abs(crop.right - right) < .001 &&
      Math.abs(crop.bottom - bottom) < .001 && Math.abs(crop.top - top) < .001;
    crop.left = left; crop.right = right; crop.bottom = bottom; crop.top = top;
    // Off the screen, or seen edge on: nothing of it is looked up.
    if (!(crop.right - crop.left > .002) || !(crop.top - crop.bottom > .002)) { crop.left = crop.bottom = -1; crop.right = crop.top = 1; }
    const sx = 2 / (crop.right - crop.left), sy = 2 / (crop.top - crop.bottom);
    Matrix.FromValuesToRef(sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, -(crop.left + crop.right) / 2 * sx, -(crop.bottom + crop.top) / 2 * sy, 0, 1, this.cropMatrix);
    return true;
  }

  /** Where a point of the mirror is found in its picture: the camera's projection, then the crop. */
  override getReflectionTextureMatrix(): Matrix {
    const scene = this.getScene();
    if (!scene || !this.cropMatrix) return super.getReflectionTextureMatrix();
    scene.getProjectionMatrix().multiplyToRef(this.cropMatrix, this.lookup);
    return this.lookup.multiplyToRef(this.toTexture, this.lookup);
  }

  /** As many pixels as the mirror covers on the screen, up to `widest` across. */
  fitResolution(widest: number): void {
    const scene = this.getScene(), engine = scene?.getEngine(), crop = this.crop, step = (n: number) => Math.max(MIN_RESOLUTION, Math.min(widest, Math.ceil(n / RESOLUTION_STEP) * RESOLUTION_STEP));
    const seen = !!engine && crop.right - crop.left < 1.9, acrossPx = seen ? (crop.right - crop.left) / 2 * engine.getRenderWidth() : widest;
    const highPx = seen ? acrossPx * (crop.top - crop.bottom) * engine.getRenderHeight() / ((crop.right - crop.left) * engine.getRenderWidth()) : widest;
    const screenWidth = engine?.getRenderWidth() ?? 0, screenHeight = engine?.getRenderHeight() ?? 0;
    if (this.screenWidth !== screenWidth || this.screenHeight !== screenHeight) this.invalidate();
    this.screenWidth = screenWidth;
    this.screenHeight = screenHeight;
    this.smallSide = seen && this.surface.name === 'side-mirror-surface' && acrossPx * highPx < 160 * 90;
    // Seat travel can cross the same bucket boundary twice a frame. Keep
    // one spare bucket on shrink. Growth and a lower quality cap are immediate.
    const stable = (n: number, current: number) => {
      const target = step(n);
      return current <= widest && target < current && current-target <= RESOLUTION_STEP ? current : target;
    };
    const width = stable(acrossPx,this.getRenderWidth()), height = stable(highPx * Math.min(1, widest / acrossPx),this.getRenderHeight());
    if (this.getRenderWidth() !== width || this.getRenderHeight() !== height) {
      this.drawnFrame = -2;
      this.resize({ width, height });
    }
  }
}

interface MirrorEntry {
  readonly surface: CarMirrorSurface;
  readonly material: ReflectionMaterial;
  readonly texture: EyeMirrorTexture;
  readonly originalReflection: BaseTexture | null;
}

function finiteVector(vector: Vector3): boolean {
  return Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z);
}

function reflectionMaterialOf(surface: CarMirrorSurface): ReflectionMaterial {
  const material = surface.mesh.material;
  if (!material || !('reflectionTexture' in material)) throw new Error(`Mirror surface ${surface.mesh.name} has no material with a reflectionTexture slot`);
  return material as ReflectionMaterial;
}

function validSurfaceVector(vector: Vector3): boolean {
  return finiteVector(vector) && vector.lengthSquared() >= MIN_VECTOR_LENGTH_SQUARED;
}

function hasMirrorReflection(material: Material | null): boolean {
  if (!material) return false;
  if ('reflectionTexture' in material && material.reflectionTexture instanceof MirrorTexture) return true;
  const subMaterials = (material as { subMaterials?: readonly Material[] }).subMaterials;
  return subMaterials?.some(subMaterial => hasMirrorReflection(subMaterial)) ?? false;
}

export class CockpitMirrors {
  private readonly entries: MirrorEntry[] = [];
  private shared?:MirrorEntry;
  private readonly mirrorMeshes = new Set<AbstractMesh>();
  private readonly inverseRoot = Matrix.Zero();
  private readonly rootNormalMatrix = Matrix.Zero();
  private readonly center = Vector3.Zero();
  private readonly normal = Vector3.Zero();
  private readonly up = Vector3.Zero();
  private readonly scratch = Vector3.Zero();
  private readonly zero = Vector3.Zero();
  private afterRenderObserver: Observer<Scene> | null = null;
  private scene: Scene | null;
  private playerRoot: TransformNode | null;
  private disposed = false;
  private listsStale = true;
  private listedCount = 0;
  private meshObservers: Observer<AbstractMesh>[] = [];

  constructor(scene: Scene, surfaces: readonly CarMirrorSurface[], playerRoot: TransformNode) {
    this.scene = scene;
    this.playerRoot = playerRoot;
    const shared = new MirrorCandidates();
    const uniqueMeshes = new Set<AbstractMesh>();
    const uniqueMaterials = new Set<Material>();
    for (const surface of surfaces) {
      if (!surface?.mesh) throw new Error('Cockpit mirror surface is missing its source mesh');
      if (uniqueMeshes.has(surface.mesh)) throw new Error(`Cockpit mirror mesh ${surface.mesh.name} is duplicated`);
      uniqueMeshes.add(surface.mesh);
      if (surface.mesh.material) {
        if (uniqueMaterials.has(surface.mesh.material)) throw new Error(`Cockpit mirror material ${surface.mesh.material.name} is shared; each physical mirror needs an independent reflection texture slot`);
        uniqueMaterials.add(surface.mesh.material);
      }
      if (!validSurfaceVector(surface.normal) || !validSurfaceVector(surface.up)) throw new Error(`Cockpit mirror surface ${surface.mesh.name} has an invalid normal/up basis`);
    }

    try {
      for (const surface of surfaces) {
        const material = reflectionMaterialOf(surface);
        let texture: EyeMirrorTexture | null = null;
        try {
          const originalReflection = material.reflectionTexture ?? null;
          texture = new EyeMirrorTexture(`cockpit-mirror-${surface.mesh.name}-${surface.mesh.uniqueId}`, scene, surface.mesh, shared);
          // With the film look applied after the scene, what a mirror draws is linear light; read as display colours it came out almost black.
          texture.gammaSpace = !scene.imageProcessingConfiguration.applyByPostProcess;
          texture.renderList = [];
          texture.refreshRate = 1;
          material.reflectionTexture = texture;
          this.entries.push({ surface, material, texture, originalReflection });
        } catch (error) {
          texture?.dispose();
          throw error;
        }
        this.mirrorMeshes.add(surface.mesh);
      }
      const stale = () => { this.listsStale = true; };
      if(pack.mirrors==='b')this.shared=this.entries.find(e=>e.surface.mesh.name==='rear-view-mirror')??this.entries[0];
      this.meshObservers = [scene.onNewMeshAddedObservable.add(stale), scene.onMeshRemovedObservable.add(stale)];
      this.refreshRenderLists();
      this.afterRenderObserver = scene.onAfterRenderObservable.add(() => {
        // Babylon asks only for mirrors in view. Stagger those, so an unseen
        // passenger mirror never takes a turn from the two the driver can see.
        let count = 0;
        for (const { texture } of this.entries) if (texture.requested) count++;
        const small = this.entries.every(({ surface, texture }) =>
          !texture.requested || surface.mesh.name === 'rear-view-mirror' || texture.smallSide);
        let slot = scene.getFrameId();
        for (const { surface, texture } of this.entries) {
          const middle = surface.mesh.name === 'rear-view-mirror';
          texture.reuseFrames=pack.mirrors==='c'?Math.max(1,Math.min(2,count-1)):1
          texture.defer = pack.mirrors==='c'?texture.requested&&count>1&&slot++%Math.min(count,3)!==0:pack.mirrors !== 'now' ? texture.requested && slot++ % 2 === 0 : count > 1 && texture.requested && !(small && middle) && slot++ % 2 === 0;
          texture.requested = false;
          texture.clearAdmission();
        }
      });
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private canRender(mesh: AbstractMesh): boolean {
    const playerRoot = this.playerRoot;
    if (!playerRoot || mesh === playerRoot || mesh.isDescendantOf(playerRoot) || this.mirrorMeshes.has(mesh)) return false;
    if (pack.mirrors !== 'now' && /^(verge-|windscreen-|weather-|forest-near-|grass-|lamp-glow)/.test(mesh.name)) return false;
    // A mirror draws the far land itself, never its depth-only stand-in.
    if ((mesh.metadata as { farOccluder?: boolean } | null)?.farOccluder || hasMirrorReflection(mesh.material)) return false;
    return true;
  }

  /**
   * Meshes come and go as the road streams in. The lists are replaced only then: Babylon's
   * renderListPredicate refills them every frame, which makes every mesh in the scene look its
   * shader up again.
   */
  private refreshRenderLists(): void {
    // (Babylon reports an added mesh one task later, so the count is compared as well.)
    if (!this.scene || (!this.listsStale && this.scene.meshes.length === this.listedCount)) return;
    this.listsStale = false; this.listedCount = this.scene.meshes.length;
    const list = this.scene.meshes.filter(mesh => this.canRender(mesh));
    for (const entry of this.entries) entry.texture.renderList = [...list];
  }

  suspend(): void {
    for (const { texture, material, originalReflection } of this.entries) {
      texture.clearAdmission();
      texture.invalidate();
      texture.defer = false;
      material.reflectionTexture = originalReflection;
    }
  }

  /** `size` is the most pixels a mirror's picture may have across (quality.ts). */
  update(eye: Vector3, size: number): void {
    const playerRoot = this.playerRoot;
    if (this.disposed || !playerRoot) return;
    if (!finiteVector(eye)) throw new TypeError('Cockpit mirror eye must be finite world coordinates');
    if (!Number.isFinite(size)) throw new TypeError('Cockpit mirror resolution must be finite');
    const resolution = Math.max(MIN_RESOLUTION, Math.min(MAX_RESOLUTION, Math.round(size)));
    const rootWorld = playerRoot.computeWorldMatrix(true);
    this.inverseRoot.copyFrom(rootWorld).invert();
    this.inverseRoot.transposeToRef(this.rootNormalMatrix);
    this.refreshRenderLists();

    const shared=this.shared;
    for (const entry of this.entries) {
      if (shared && entry !== shared) {
        entry.texture.clearAdmission();
        if (entry.material.reflectionTexture !== shared.texture) entry.material.reflectionTexture = shared.texture;
        continue;
      }
      const texture = entry.texture;
      if (entry.material.reflectionTexture !== texture) entry.material.reflectionTexture = texture;
      texture.fitResolution(resolution);
      texture.level = mirrorDimming(this.scene!.imageProcessingConfiguration.exposure);
      const linear = this.scene!.imageProcessingConfiguration.applyByPostProcess;
      if (texture.gammaSpace === linear) { texture.gammaSpace = !linear; entry.material.markAsDirty(1); }
      const meshWorld = entry.surface.mesh.computeWorldMatrix(true);
      Vector3.TransformCoordinatesToRef(this.zero, meshWorld, this.center);
      Vector3.TransformNormalToRef(entry.surface.normal, this.rootNormalMatrix, this.normal);
      if (!validSurfaceVector(this.normal)) throw new Error(`Cockpit mirror surface ${entry.surface.mesh.name} has a degenerate world normal`);
      this.normal.normalize();
      Vector3.TransformNormalToRef(entry.surface.up, this.rootNormalMatrix, this.up);
      this.scratch.copyFrom(this.normal).scaleInPlace(Vector3.Dot(this.up, this.normal));
      this.up.subtractInPlace(this.scratch);
      if (!validSurfaceVector(this.up)) throw new Error(`Cockpit mirror surface ${entry.surface.mesh.name} has parallel normal/up vectors`);
      this.scratch.copyFrom(this.normal).scaleInPlace(-1);
      Plane.FromPositionAndNormalToRef(this.center, this.scratch, texture.mirrorPlane);
      if (texture.mirrorPlane.signedDistanceTo(eye) < 0) texture.admit(eye);
      else texture.clearAdmission();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const scene = this.scene;
    if (scene && this.afterRenderObserver) {
      scene.onAfterRenderObservable.remove(this.afterRenderObserver);
    }
    this.afterRenderObserver = null;
    for (const observer of this.meshObservers.splice(0)) observer.remove();
    for (let index = this.entries.length - 1; index >= 0; index--) {
      const entry = this.entries.splice(index, 1)[0]!;
      entry.material.reflectionTexture = entry.originalReflection;
      entry.texture.dispose();
    }
    this.mirrorMeshes.clear();
    this.scene = null;
    this.playerRoot = null;
  }
}
