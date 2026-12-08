import type { Scene } from '@babylonjs/core/scene';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Effect } from '@babylonjs/core/Materials/effect';

// Babylon 9.38.1 checks this cache from ThinEngine.areAllEffectsReady.
// Observe only readiness calls it already makes; never compile or poll an effect here.
export function observeWebGLReadiness(scene: Scene, engine: Engine): () => void {
  const original = engine.areAllEffectsReady;
  let lastSignature = '';
  let emitted = 0;
  const report = (pendingEffects: Array<{ name: string; compilationError: boolean }>, effectsReady: boolean) => {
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
    const pendingEffects: Array<{ name: string; compilationError: boolean }> = [];
    for (const effect of new Set(Object.values(cache))) {
      const check = effect.isReady;
      const probe = function(this: Effect) {
        const ready = check.call(this);
        if (!ready) {
          const name = typeof this.name === 'string' ? this.name : this.name.spectorName ?? this.name.vertex ?? 'inline';
          pendingEffects.push({ name: name.slice(0, 120), compilationError: !!this.getCompilationError() });
        }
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
      report(pendingEffects, ready);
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
