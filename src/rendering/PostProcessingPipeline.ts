import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export type GraphicsQuality = 'cinematic' | 'balanced' | 'performance';

const QUALITY_STORAGE_KEY = 'jjk_shrine_graphics_v6';

const LiveActionFilmShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uChromatic: { value: 0.001 },
    uVignette: { value: 0.26 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uChromatic;
    uniform float uVignette;
    uniform float uTime;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 offset = (vUv - 0.5) * uChromatic;
      float r = texture2D(tDiffuse, clamp(vUv + offset, 0.0, 1.0)).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, clamp(vUv - offset, 0.0, 1.0)).b;
      vec3 col = vec3(r, g, b);

      // Gentle cinematic lens vignette
      float dist = distance(vUv, vec2(0.5));
      col *= smoothstep(1.02, 0.34, dist * (1.0 + uVignette * 0.4));

      // Subtle live-action sensor film grain
      float grain = (rand(vUv + fract(uTime)) - 0.5) * 0.016;
      col = clamp(col + grain, 0.0, 1.0);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * Manages the Live-Action Cinematic Post-Processing pipeline:
 * - RenderPass -> UnrealBloomPass (optical glow on HDR cursed energy, magma & neon)
 * - OutputPass (ACES Filmic tone mapping + sRGB conversion)
 * - LiveActionFilmShader (chromatic aberration impact spikes, gentle lens vignette & micro grain)
 * - 3 Graphics Quality presets (cinematic / balanced / performance) for smooth Android FPS
 */
export class PostProcessingPipeline {
  public quality: GraphicsQuality;
  private readonly composer: EffectComposer | null;
  private readonly bloomPass: UnrealBloomPass | null;
  private readonly filmPass: ShaderPass | null;
  private chromaticPulse = 0;
  private elapsed = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer | null,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    initialWidth = 1280,
    initialHeight = 720,
    isMobileHint = false,
  ) {
    this.quality = this.loadSavedQuality(isMobileHint);

    if (!renderer) {
      this.composer = null;
      this.bloomPass = null;
      this.filmPass = null;
      return;
    }

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initialWidth, initialHeight),
      0.34, // strength: crisp optical glow on emissives without blowing out asphalt
      0.42, // radius
      0.92, // threshold: only HDR cursed energy, magma, and neon bloom
    );
    this.composer.addPass(this.bloomPass);

    // OutputPass runs BEFORE the sRGB film shader so ACES tone mapping is clean and never double-encoded
    this.composer.addPass(new OutputPass());

    this.filmPass = new ShaderPass(LiveActionFilmShader);
    this.composer.addPass(this.filmPass);

    this.applyQualitySettings(initialWidth, initialHeight);
  }

  private loadSavedQuality(isMobileHint: boolean): GraphicsQuality {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(QUALITY_STORAGE_KEY) : null;
      if (saved === 'cinematic' || saved === 'balanced' || saved === 'performance') return saved;
    } catch {
      /* ignore */
    }
    return isMobileHint ? 'balanced' : 'cinematic';
  }

  public setQuality(q: GraphicsQuality, width: number, height: number): void {
    this.quality = q;
    try {
      if (typeof window !== 'undefined') window.localStorage.setItem(QUALITY_STORAGE_KEY, q);
    } catch {
      /* ignore */
    }
    this.applyQualitySettings(width, height);
  }

  public cycleQuality(width: number, height: number): GraphicsQuality {
    const order: GraphicsQuality[] = ['cinematic', 'balanced', 'performance'];
    const next = order[(order.indexOf(this.quality) + 1) % order.length];
    this.setQuality(next, width, height);
    return next;
  }

  private applyQualitySettings(width: number, height: number): void {
    if (!this.renderer) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const maxDpr = this.quality === 'cinematic' ? 2.0 : this.quality === 'balanced' ? 1.5 : 1.0;
    this.renderer.setPixelRatio(Math.min(dpr, maxDpr));
    this.renderer.setSize(width, height);

    if (this.composer) {
      this.composer.setPixelRatio(Math.min(dpr, maxDpr));
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = this.quality !== 'performance';
      this.bloomPass.strength = this.quality === 'cinematic' ? 0.36 : 0.28;
      this.bloomPass.radius = this.quality === 'cinematic' ? 0.44 : 0.35;
    }
    if (this.filmPass) {
      this.filmPass.enabled = this.quality === 'cinematic';
    }
  }

  public pulseChromatic(strength = 0.014): void {
    this.chromaticPulse = Math.max(this.chromaticPulse, strength);
  }

  public resize(width: number, height: number): void {
    this.applyQualitySettings(width, height);
  }

  public render(dt: number): void {
    this.elapsed += dt;
    if (this.chromaticPulse > 0) {
      this.chromaticPulse = Math.max(0, this.chromaticPulse - dt * 0.045);
    }
    if (this.filmPass) {
      this.filmPass.uniforms['uTime'].value = this.elapsed;
      this.filmPass.uniforms['uChromatic'].value = 0.0008 + this.chromaticPulse;
    }

    if (!this.renderer) return;
    if (this.quality === 'performance' || !this.composer) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }
  }

  public dispose(): void {
    this.composer?.dispose();
  }
}
