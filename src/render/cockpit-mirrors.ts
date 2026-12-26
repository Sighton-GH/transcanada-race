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

class EyeMirrorTexture extends MirrorTexture {
  private readonly eye = Vector3.Zero();
  private readonly eyeDelta = Vector3.Zero();
  private readonly eyeDeltaInView = Vector3.Zero();
  private readonly mirroredEye = Vector3.Zero();
  private readonly viewMatrix = Matrix.Zero();
  private readonly reflectionMatrix = Matrix.Zero();
  private readonly reflectedViewMatrix = Matrix.Zero();
  private admitted = false;
  private shadowsOutside = true;
  private readonly visibleMeshes: AbstractMesh[] = [];
  /** The part of the screen (-1 to 1) this mirror covers: all of its picture is spent on that part. */
  private readonly crop = { left: -1, right: 1, bottom: -1, top: 1 };
  private readonly cropMatrix = Matrix.Identity();
  private readonly projection = Matrix.Zero();
  private readonly lookup = Matrix.Zero();
  private readonly toTexture = Matrix.FromValues(.5, 0, 0, 0, 0, -.5, 0, 0, 0, 0, 0, 0, .5, .5, 1, 1);
  private readonly corner = Vector3.Zero();

  constructor(name: string, scene: Scene, private readonly surface: AbstractMesh) {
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
      for (let index = 0; index < length; index++) {
        const mesh = candidates![index];
        // The far land's depth-only copy stands in for the far view, which a mirror draws itself.
        if (!mesh || (mesh.metadata as { farOccluder?: boolean } | null)?.farOccluder || mesh.isBlocked || !mesh.isEnabled() || !mesh.isVisible || !mesh.subMeshes?.length) continue;
        if (!mesh.infiniteDistance && !mesh.alwaysSelectAsActiveMesh) {
          mesh.computeWorldMatrix();
          if ((planes && !mesh.isInFrustum(planes)) ||
            mesh.getBoundingInfo().boundingBox.vectorsWorld.every(corner => this.mirrorPlane.signedDistanceTo(corner) > 1e-6)) continue;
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

  override _shouldRender(): boolean {
    return this.admitted && super._shouldRender();
  }

  private applyDrivingEye(): void {
    const scene = this.getScene();
    const camera = scene?.activeCamera;
    if (!scene || !camera) return;
    this.viewMatrix.copyFrom(camera.getViewMatrix());
    this.eyeDelta.copyFrom(this.eye).subtractInPlace(camera.globalPosition);
    Vector3.TransformNormalToRef(this.eyeDelta, this.viewMatrix, this.eyeDeltaInView);
    this.viewMatrix.addTranslationFromFloats(-this.eyeDeltaInView.x, -this.eyeDeltaInView.y, -this.eyeDeltaInView.z);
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
  private fitCrop(projection: Matrix): void {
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
    crop.left = Math.max(-1, left - wide); crop.right = Math.min(1, right + wide); crop.bottom = Math.max(-1, bottom - high); crop.top = Math.min(1, top + high);
    // Off the screen, or seen edge on: nothing of it is looked up.
    if (!(crop.right - crop.left > .002) || !(crop.top - crop.bottom > .002)) { crop.left = crop.bottom = -1; crop.right = crop.top = 1; }
    const sx = 2 / (crop.right - crop.left), sy = 2 / (crop.top - crop.bottom);
    Matrix.FromValuesToRef(sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, -(crop.left + crop.right) / 2 * sx, -(crop.bottom + crop.top) / 2 * sy, 0, 1, this.cropMatrix);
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
    const width = step(acrossPx), height = step(highPx * Math.min(1, widest / acrossPx));
    if (this.getRenderWidth() !== width || this.getRenderHeight() !== height) this.resize({ width, height });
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
  private readonly mirrorMeshes = new Set<AbstractMesh>();
  private readonly inverseRoot = Matrix.Zero();
  private readonly rootNormalMatrix = Matrix.Zero();
  private readonly center = Vector3.Zero();
  private readonly normal = Vector3.Zero();
  private readonly up = Vector3.Zero();
  private readonly scratch = Vector3.Zero();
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
          texture = new EyeMirrorTexture(`cockpit-mirror-${surface.mesh.name}-${surface.mesh.uniqueId}`, scene, surface.mesh);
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
      this.meshObservers = [scene.onNewMeshAddedObservable.add(stale), scene.onMeshRemovedObservable.add(stale)];
      this.refreshRenderLists();
      this.afterRenderObserver = scene.onAfterRenderObservable.add(() => {
        for (const entry of this.entries) entry.texture.clearAdmission();
      });
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private canRender(mesh: AbstractMesh): boolean {
    const playerRoot = this.playerRoot;
    if (!playerRoot || mesh === playerRoot || mesh.isDescendantOf(playerRoot) || this.mirrorMeshes.has(mesh)) return false;
    if (hasMirrorReflection(mesh.material)) return false;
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

    for (const entry of this.entries) {
      const texture = entry.texture;
      if (entry.material.reflectionTexture !== texture) entry.material.reflectionTexture = texture;
      texture.fitResolution(resolution);
      texture.level = mirrorDimming(this.scene!.imageProcessingConfiguration.exposure);
      const linear = this.scene!.imageProcessingConfiguration.applyByPostProcess;
      if (texture.gammaSpace === linear) { texture.gammaSpace = !linear; entry.material.markAsDirty(1); }
      const meshWorld = entry.surface.mesh.computeWorldMatrix(true);
      Vector3.TransformCoordinatesToRef(Vector3.Zero(), meshWorld, this.center);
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
