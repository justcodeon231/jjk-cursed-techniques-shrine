import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

/**
 * Provides physical Rayleigh/Mie atmospheric sky (`THREE.Sky`) during daylight/dawn/sunset
 * and clean, artifact-free PBR Image-Based Lighting (`RoomEnvironment` via `PMREMGenerator`)
 * so glass skyscrapers, wet Shibuya puddles, silver trim, and sculpted characters reflect
 * crisp specular highlights without HDR blowout on mobile or software WebGL.
 */
export class EnvironmentLighting {
  private readonly sky: Sky;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envRenderTarget: THREE.WebGLRenderTarget;
  private readonly nightFillLight: THREE.HemisphereLight;

  constructor(
    renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = this.pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.65;

    this.sky = new Sky();
    this.sky.scale.setScalar(260);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // Subtle cool-indigo Shibuya night bounce light so dark night scenes stay cinematic & legible
    this.nightFillLight = new THREE.HemisphereLight(0x3a4f7a, 0x161926, 0.45);
    this.scene.add(this.nightFillLight);

    this.applySolarState(new THREE.Vector3(0.7, 0.35, 0.32).normalize(), 0.2);
  }

  public setVisible(visible: boolean): void {
    this.sky.visible = visible;
    this.nightFillLight.visible = visible;
  }

  public syncPosition(playerPos: THREE.Vector3): void {
    this.sky.position.set(playerPos.x, 0, playerPos.z);
  }

  public applySolarState(sunDir: THREE.Vector3, nightFactor: number): void {
    const nf = Math.max(0, Math.min(1, nightFactor));
    // Show physical Rayleigh/Mie sky during Dawn, Day, and Sunset; switch to deep dark Shibuya sky at Night
    const showPhysicalSky = nf < 0.72;
    this.sky.visible = showPhysicalSky;
    if (showPhysicalSky) {
      const clampedSun = sunDir.clone();
      if (clampedSun.y < 0.025) clampedSun.y = 0.025;
      clampedSun.normalize();
      const u = this.sky.material.uniforms;
      u['turbidity'].value = 5.5;
      u['rayleigh'].value = 1.8;
      u['mieCoefficient'].value = 0.004;
      u['mieDirectionalG'].value = 0.82;
      u['sunPosition'].value.copy(clampedSun);
    }

    // Controlled IBL intensity: crisp metallic & wet-puddle reflections without ever blowing out to white
    this.scene.environmentIntensity = 0.36 + (1 - nf) * 0.46;
    this.nightFillLight.intensity = 0.25 + nf * 0.68;
  }

  public dispose(): void {
    this.scene.remove(this.sky);
    this.scene.remove(this.nightFillLight);
    this.envRenderTarget.dispose();
    this.pmrem.dispose();
  }
}
