import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * Provides clean, balanced PBR Image-Based Lighting (`RoomEnvironment` via `PMREMGenerator`)
 * so glass skyscrapers, wet Shibuya puddles, silver trim, and sculpted characters catch
 * realistic specular reflections without washing out shadows or blinding the sky.
 */
export class EnvironmentLighting {
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envRenderTarget: THREE.WebGLRenderTarget;

  constructor(
    renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = this.pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.24;
  }

  public setVisible(_visible: boolean): void {
    // Environment map stays active across all arenas for consistent metallic/PBR speculars
  }

  public syncPosition(_playerPos: THREE.Vector3): void {
    // No skybox dome offset needed; ArenaBiome manages sky color, fog, and sun/moon rig
  }

  public applySolarState(_sunDir: THREE.Vector3, nightFactor: number): void {
    const nf = Math.max(0, Math.min(1, nightFactor));
    // Subtle, dark-cinematic reflection intensity: 0.16 at night, 0.34 at midday
    this.scene.environmentIntensity = 0.16 + (1 - nf) * 0.18;
  }

  public dispose(): void {
    this.envRenderTarget.dispose();
    this.pmrem.dispose();
  }
}
