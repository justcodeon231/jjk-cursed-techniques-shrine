import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface LoadedGlbCharacter {
  scene: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
  playClip: (nameHint: 'idle' | 'run' | 'attack' | 'cast') => void;
}

interface ModelManifest {
  models?: Record<string, string>;
}

/**
 * Optional drop-in photorealistic SkinnedMesh `.glb` character pipeline.
 * Reads `/models/manifest.json` once (HTTP 200, zero 404 console noise).
 * When a user drops a rigged Mixamo/Blender/AI-3D `.glb` into `public/models/`
 * and maps it in `manifest.json` (e.g. `"gojo": "/models/gojo.glb"`), it loads
 * automatically and drives skeletal animations via `THREE.AnimationMixer`.
 */
export class GlbModelLoader {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<string, Promise<LoadedGlbCharacter | null>>();
  private manifestPromise: Promise<Record<string, string>> | null = null;

  private getManifest(): Promise<Record<string, string>> {
    if (this.manifestPromise) return this.manifestPromise;
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      this.manifestPromise = Promise.resolve({});
      return this.manifestPromise;
    }
    this.manifestPromise = fetch('/models/manifest.json')
      .then((res) => (res.ok ? (res.json() as Promise<ModelManifest>) : { models: {} }))
      .then((data) => data.models ?? {})
      .catch(() => ({}));
    return this.manifestPromise;
  }

  public loadOptionalCharacter(modelId: string, targetHeight = 1.82): Promise<LoadedGlbCharacter | null> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return Promise.resolve(null);
    }
    const existing = this.cache.get(modelId);
    if (existing) return existing;

    const promise = this.getManifest()
      .then((models) => {
        const url = models[modelId];
        if (!url) return null;
        return new Promise<GLTF | null>((resolve) => {
          this.loader.load(
            url,
            (gltf) => resolve(gltf),
            undefined,
            () => resolve(null),
          );
        });
      })
      .then((gltf) => {
        if (!gltf) return null;
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        const h = Math.max(0.01, box.max.y - box.min.y);
        root.scale.setScalar(targetHeight / h);
        root.position.y = -box.min.y * (targetHeight / h);
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });

        const mixer = new THREE.AnimationMixer(root);
        const actions: Record<string, THREE.AnimationAction> = {};
        for (const clip of gltf.animations) {
          actions[clip.name.toLowerCase()] = mixer.clipAction(clip);
        }

        let currentAction: THREE.AnimationAction | null = null;
        const playClip = (hint: 'idle' | 'run' | 'attack' | 'cast') => {
          const keys = Object.keys(actions);
          const matchKey =
            keys.find((k) => k.includes(hint)) ??
            (hint === 'attack' ? keys.find((k) => k.includes('slash') || k.includes('punch')) : undefined) ??
            keys[0];
          if (!matchKey) return;
          const next = actions[matchKey];
          if (next === currentAction) return;
          next.reset().fadeIn(0.14).play();
          currentAction?.fadeOut(0.14);
          currentAction = next;
        };
        playClip('idle');

        return { scene: root, mixer, actions, playClip };
      })
      .catch(() => null);

    this.cache.set(modelId, promise);
    return promise;
  }
}
