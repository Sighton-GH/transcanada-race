import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Observer } from '@babylonjs/core/Misc/observable';
import type { Scene } from '@babylonjs/core/scene';
import type { CarMirrorSurface } from './car';

const MIN_RESOLUTION = 16;
const MAX_RESOLUTION = 512;
const INITIAL_RESOLUTION = 64;
const MIN_VECTOR_LENGTH_SQUARED = 1e-12;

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
  private readonly visibleMeshes: AbstractMesh[] = [];

  constructor(name: string, scene: Scene) {
    super(name, INITIAL_RESOLUTION, scene, true);
    this.onBeforeRenderObservable.add(() => this.applyDrivingEye());
    this.getCustomRenderList = (_pass, candidates, length) => {
      const visible = this.visibleMeshes;
      visible.length = 0;
      // An explicit Babylon render list bypasses scene frustum culling.
      const planes = scene.frustumPlanes;
      for (let index = 0; index < length; index++) {
        const mesh = candidates![index];
        if (!mesh || mesh.isBlocked || !mesh.isEnabled() || !mesh.isVisible || !mesh.subMeshes?.length) continue;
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
    scene.setTransformMatrix(this.reflectedViewMatrix, scene.getProjectionMatrix());
    Vector3.TransformCoordinatesToRef(this.eye, this.reflectionMatrix, this.mirroredEye);
    scene._mirroredCameraPosition = this.mirroredEye;
    scene._forcedViewPosition = this.mirroredEye;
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
          texture = new EyeMirrorTexture(`cockpit-mirror-${surface.mesh.name}-${surface.mesh.uniqueId}`, scene);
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
      if (texture.getRenderWidth() !== resolution || texture.getRenderHeight() !== resolution) texture.resize(resolution);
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
