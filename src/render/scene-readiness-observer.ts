import type { Scene } from '@babylonjs/core/scene';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Effect } from '@babylonjs/core/Materials/effect';

type PendingEffect = {
  name: string;
  compilationError: boolean;
  variant: string;
  owners: Array<{ mesh: string; material: string | null; enabled: boolean }>;
};

function effectVariant(key: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function describePendingEffect(scene: Scene, effect: Effect): PendingEffect {
  const name = typeof effect.name === 'string' ? effect.name : effect.name.spectorName ?? effect.name.vertex ?? 'inline';
  const owners: PendingEffect['owners'] = [];
  for (const mesh of scene.meshes) {
    if (mesh.subMeshes?.some(sub => sub.effect === effect)) {
      owners.push({ mesh: mesh.name.slice(0, 100), material: mesh.material?.name.slice(0, 100) ?? null, enabled: mesh.isEnabled() });
      if (owners.length === 4) break;
    }
  }
  return {
    name: name.slice(0, 120),
    compilationError: !!effect.getCompilationError(),
    variant: effectVariant(effect.key),
    owners
  };
}

// Babylon 9.38.1 checks this cache from ThinEngine.areAllEffectsReady.
// Observe only readiness calls it already makes; never compile or poll an effect here.
export function observeWebGLReadiness(scene: Scene, engine: Engine): () => void {
  const original = engine.areAllEffectsReady;
  let lastSignature = '';
  let emitted = 0;
  const report = (pendingEffects: PendingEffect[], effectsReady: boolean) => {
    const detail = { pendingData: scene.getWaitingItemsCount(), effectsReady, pendingEffects };
    const signature = JSON.stringify(detail);
    if (signature === lastSignature || emitted >= 16) return;
    lastSignature = signature;
    emitted++;
    performance.mark('tcr-scene-readiness:effects', { detail });
  };
  const wrapped = function(this: Engine) {
    const cache = (this as unknown as { _compiledEffects?: Record<string, Effect> })._compiledEffects;
    if (!cache || emitted >= 16) return original.call(this);
    const restore: Array<() => void> = [];
    const pending: Effect[] = [];
    for (const effect of new Set(Object.values(cache))) {
      const check = effect.isReady;
      const probe = function(this: Effect) {
        const ready = check.call(this);
        if (!ready) pending.push(this);
        return ready;
      };
      const owned = Object.hasOwn(effect, 'isReady');
      effect.isReady = probe;
      restore.push(() => {
        if (effect.isReady !== probe) return;
        if (owned) effect.isReady = check;
        else Reflect.deleteProperty(effect, 'isReady');
      });
    }
    try {
      const ready = original.call(this);
      report(pending.map(effect => describePendingEffect(scene, effect)), ready);
      return ready;
    } finally {
      for (const undo of restore) undo();
    }
  };
  const owned = Object.hasOwn(engine, 'areAllEffectsReady');
  engine.areAllEffectsReady = wrapped;
  return () => {
    if (engine.areAllEffectsReady !== wrapped) return;
    if (owned) engine.areAllEffectsReady = original;
    else Reflect.deleteProperty(engine, 'areAllEffectsReady');
  };
}
